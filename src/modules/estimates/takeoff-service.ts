/** Saves the take-off page: the rooms, the measure sheets, and what each line of the estimate is measured from. */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { D } from "@/lib/money";
import { applyTakeoff, measuredLines } from "./takeoff-core";
import type { RoomInput, SheetInput, TakeoffInput } from "./schema";
import { draftVersion, log, recomputeTotals } from "./service";

const dec = (v: string | null | undefined) => (v ? D(v) : null);

/** Replaces the version's rooms with these. */
export async function writeRooms(tx: Tx, versionId: string, rooms: RoomInput[]) {
  await tx.estimateRoom.deleteMany({ where: { versionId } });
  const rows = rooms.map(({ openings, ...r }, sortOrder) => ({
    openings,
    data: {
      ...r,
      versionId,
      level: r.level ?? null,
      length: dec(r.length),
      width: dec(r.width),
      height: dec(r.height),
      tileHeight: dec(r.tileHeight),
      floorArea: dec(r.floorArea),
      perimeter: dec(r.perimeter),
      waterproofHeight: dec(r.waterproofHeight),
      sortOrder,
    },
  }));
  const plain = rows.filter((r) => !r.openings.length);
  if (plain.length) await tx.estimateRoom.createMany({ data: plain.map((r) => r.data) });
  for (const r of rows.filter((x) => x.openings.length))
    await tx.estimateRoom.create({
      data: { ...r.data, openings: { create: r.openings.map((o, sortOrder) => ({ ...o, sortOrder })) } },
    });
}

/**
 * Writes the sheets under the ids they have, so the lines measured from them stay tied. Answers the id of each sheet by
 * its key, and the ones the page dropped: those are deleted once no line is measured from them.
 */
export async function writeSheets(tx: Tx, versionId: string, sheets: SheetInput[]) {
  const had = new Set(
    (await tx.estimateMeasureSheet.findMany({ where: { versionId }, select: { id: true } })).map((s) => s.id),
  );
  const kept = sheets.flatMap((s) => (s.id ? [s.id] : []));
  if (kept.some((id) => !had.has(id)) || new Set(kept).size !== kept.length) throw NotFound("كشف الحصر");
  const codes = [...new Set(sheets.map((s) => s.unitCode))];
  if ((await tx.unit.count({ where: { code: { in: codes } } })) !== codes.length)
    throw Validation("الوحدات غير صحيحة", [{ message: "IMPORT_UNKNOWN_UNIT" }]);
  const ids = new Map<string, string>();
  for (const [sortOrder, s] of sheets.entries()) {
    const data = { nameAr: s.nameAr, unitCode: s.unitCode, sortOrder };
    const sheet = s.id
      ? await tx.estimateMeasureSheet.update({ where: { id: s.id }, data, select: { id: true } })
      : await tx.estimateMeasureSheet.create({ data: { ...data, versionId }, select: { id: true } });
    if (s.id) await tx.estimateMeasureRow.deleteMany({ where: { sheetId: s.id } });
    if (s.rows.length)
      await tx.estimateMeasureRow.createMany({
        data: s.rows.map((r, i) => ({
          sheetId: sheet.id,
          place: r.place ?? null,
          label: r.label ?? null,
          deduct: r.deduct,
          count: dec(r.count),
          length: dec(r.length),
          width: dec(r.width),
          height: dec(r.height),
          sortOrder: i,
        })),
      });
    ids.set(s.key, sheet.id);
  }
  return { ids, dropped: [...had].filter((id) => !kept.includes(id)) };
}

/** Replaces the version's rooms, writes its sheets and the rules sent with them, then measures every linked line again. */
export async function saveTakeoff(ctx: Ctx, input: TakeoffInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(
    async (tx) => {
      const v = await draftVersion(tx, input.versionId, input.expectedRevision);
      const count = async () => ({
        rooms: await tx.estimateRoom.count({ where: { versionId: v.id } }),
        sheets: await tx.estimateMeasureSheet.count({ where: { versionId: v.id } }),
      });
      const before = await count();
      const had = await measuredLines(tx, v.id);
      await writeRooms(tx, v.id, input.rooms);
      const sheets = input.sheets ? await writeSheets(tx, v.id, input.sheets) : null;
      await tx.estimateVersion.update({ where: { id: v.id }, data: { waterproofUpstand: D(input.waterproofUpstand) } });
      if (input.rules.length) {
        const ids = input.rules.map((r) => r.lineId);
        const own = await tx.estimateLine.count({ where: { versionId: v.id, id: { in: ids } } });
        if (own !== new Set(ids).size) throw NotFound("البند");
        const known = new Set(
          (await tx.estimateMeasureSheet.findMany({ where: { versionId: v.id }, select: { id: true } })).map(
            (s) => s.id,
          ),
        );
        const sheetId = (r: (typeof input.rules)[number]) => {
          if (r.measure !== "SHEET") return null;
          const id = sheets?.ids.get(r.sheet!) ?? r.sheet!;
          if (!known.has(id)) throw NotFound("كشف الحصر");
          return id;
        };
        for (const r of input.rules)
          await tx.estimateLine.update({
            where: { id: r.lineId },
            data: {
              takeoffMeasure: r.measure,
              measureSheetId: sheetId(r),
              takeoffRooms: r.measure ? r.rooms : [],
              takeoffRoomNames: r.measure ? r.names : [],
              takeoffFactor: D(r.measure ? r.factor : "1"),
              takeoffExtra: D(r.measure ? r.extra : "0"),
              qtyManual: r.measure ? r.manual : false,
            },
          });
      }
      if (sheets?.dropped.length) {
        const used = await tx.estimateLine.count({ where: { measureSheetId: { in: sheets.dropped } } });
        if (used) throw Conflict("MEASURE_SHEET_IN_USE", "في بنود بتاخد كميتها من الكشف ده");
        await tx.estimateMeasureSheet.deleteMany({ where: { id: { in: sheets.dropped } } });
      }
      const { changed } = await applyTakeoff(tx, v.id, had);
      const totals = await recomputeTotals(tx, v.id);
      const zero = await tx.estimateLine.count({ where: { versionId: v.id, qty: 0 } });
      await log(tx, ctx, "estimate.takeoff", "EstimateVersion", v.id, before, {
        ...(await count()),
        rules: input.rules.length,
        changed,
        directCost: totals.directCost,
      });
      return { changed, zero };
    },
    { timeout: 30_000 },
  );
}
