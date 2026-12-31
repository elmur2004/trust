/**
 * Writes an estimate read from Excel: a new estimate, or a template to start the next ones from. A line whose name
 * and unit are in the catalog is that item (its materials and labour come with it); the others are priced as the
 * sheet says, or become fixed-price items first when asked, so the next estimate finds them (`items.ts` says which).
 * One transaction.
 */
import "server-only";
import { normalizeArabic, searchKeyOf } from "@/lib/arabic";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Validation } from "@/lib/errors";
import { D, Decimal, round2, round4 } from "@/lib/money";
import { asDbDate, todayCairo } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";
import { kindOfName } from "../room-words";
import type { ImportInput } from "../schema";
import { createEstimateIn, insertLine, log, priceCatalogLine, recomputeTotals, versionPricing } from "../service";
import { suggestRule, suggestRules } from "../suggest";
import { categoryNameOf, itemKey, itemsOfSheet, NAME_MAX, type Item } from "./items";
import type { ImportedLine } from "./parse";

/** Active catalog items by name and unit. */
async function itemsByName(client: Tx | typeof db) {
  const rows = await client.catalogItem.findMany({
    where: { isActive: true },
    select: {
      id: true,
      nameAr: true,
      pricingMode: true,
      fixedUnitPrice: true,
      unit: { select: { code: true } },
      category: { select: { nameAr: true } },
    },
  });
  const seen = new Map<string, Item[]>();
  for (const r of rows) {
    const k = itemKey(r.nameAr, r.unit.code);
    const price = r.pricingMode === "FIXED" ? r.fixedUnitPrice : null;
    seen.set(k, [...(seen.get(k) ?? []), { id: r.id, section: normalizeArabic(r.category.nameAr), price }]);
  }
  return seen;
}

/** For the preview: which of these lines the catalog already knows. */
export async function matchLines(ctx: Ctx, lines: ImportedLine[]) {
  assertCan(ctx, "estimate.edit");
  return itemsOfSheet(lines, await itemsByName(db), false).map((item) => !!item);
}

async function templateIn(tx: Tx, ctx: Ctx, input: ImportInput, fill: (versionId: string) => Promise<void>) {
  const s = await getSettings(tx, ["estimate.defaultSupervisionPct", "estimate.defaultTerms"]);
  const region = await tx.region.findUnique({ where: { id: input.regionId }, select: { isActive: true } });
  if (!region?.isActive) throw Validation("المنطقة مؤرشفة أو مش موجودة", [{ message: "INACTIVE_REFERENCE" }]);
  const t = await tx.estimate.create({ data: { kind: "TEMPLATE", title: input.title, createdById: ctx.userId } });
  const v = await tx.estimateVersion.create({
    data: {
      estimateId: t.id,
      versionNo: 1,
      regionId: input.regionId,
      priceListAsOf: asDbDate(todayCairo()),
      supervisionPct: D(s["estimate.defaultSupervisionPct"]),
      terms: s["estimate.defaultTerms"],
      createdById: ctx.userId,
    },
  });
  await fill(v.id);
  await recomputeTotals(tx, v.id);
  return { estimateId: t.id, versionId: v.id, versionNo: 1 };
}

/** A line of the sheet as a fixed-price item, under a category named like its section. */
async function catalogItemFor(
  tx: Tx,
  ctx: Ctx,
  l: Omit<ImportedLine, "rate"> & { unitCode: string; rate: Decimal },
  cats: Map<string, string>,
) {
  const section = categoryNameOf(l);
  const key = normalizeArabic(section);
  if (!cats.has(key)) {
    const c = await tx.itemCategory.create({ data: { nameAr: section, sortOrder: cats.size } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "catalog.category.save",
      entityType: "ItemCategory",
      entityId: c.id,
      after: c,
    });
    cats.set(key, c.id);
  }
  const unit = await tx.unit.findUniqueOrThrow({ where: { code: l.unitCode }, select: { id: true } });
  // an item of the catalog is for any apartment: it asks for a kind of room, never for one room by name
  const guess = suggestRule(l.description, l.unitCode);
  const rule = guess && { ...guess, rooms: [...new Set([...guess.rooms, ...guess.names.map(kindOfName)])] };
  const nameAr = l.description.slice(0, NAME_MAX);
  const item = await tx.catalogItem.create({
    data: {
      nameAr,
      descriptionAr: l.description.length > NAME_MAX ? l.description : null,
      categoryId: cats.get(key)!,
      unitId: unit.id,
      pricingMode: "FIXED",
      fixedUnitPrice: l.rate,
      searchKey: searchKeyOf(nameAr),
      ...(rule ? { takeoffMeasure: rule.measure, takeoffRooms: rule.rooms, takeoffFactor: D(rule.factor) } : {}),
    },
  });
  await audit(tx, {
    actorId: ctx.userId,
    action: "catalog.item.save",
    entityType: "CatalogItem",
    entityId: item.id,
    after: item,
  });
  return item.id;
}

interface Counts {
  /** Lines that are items of the catalog already, items made from the sheet, and lines priced on their own. */
  matched: number;
  created: number;
  custom: number;
}

async function fillVersion(
  tx: Tx,
  ctx: Ctx,
  versionId: string,
  input: ImportInput,
  lines: ImportedLine[],
  reason: string,
): Promise<Counts> {
  // two imports at once would each make the same new item
  if (input.addToCatalog) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('estimate.import'))`;
  const items = itemsOfSheet(lines, await itemsByName(tx), !!input.addToCatalog);
  const cats = new Map(
    (await tx.itemCategory.findMany({ where: { parentId: null }, select: { id: true, nameAr: true } })).map((c) => [
      normalizeArabic(c.nameAr),
      c.id,
    ]),
  );
  const pricing = await versionPricing(tx, versionId);
  const sections = new Map<string, string>();
  const counts: Counts = { matched: 0, created: 0, custom: 0 };
  const guesses = suggestRules(lines.map((l) => ({ ...l, id: String(l.row), unitCode: l.unitCode! })));
  for (const [i, raw] of lines.entries()) {
    const l = { ...raw, unitCode: raw.unitCode! };
    const rate = l.rate ? round4(l.rate) : null;
    const item = items[i];
    if (!item) counts.custom++;
    else if (item.id) counts.matched++;
    else {
      item.id = await catalogItemFor(tx, ctx, { ...l, rate: rate! }, cats);
      counts.created++;
    }

    const title = l.section || input.title.slice(0, 120);
    if (!sections.has(title)) {
      const s = await tx.estimateSection.create({
        data: {
          versionId,
          titleAr: title,
          categoryId: cats.get(normalizeArabic(title)) ?? null,
          sortOrder: sections.size,
        },
      });
      sections.set(title, s.id);
    }
    const guess = guesses.get(String(l.row));
    const extra = {
      ...(guess
        ? {
            takeoffMeasure: guess.measure,
            takeoffRooms: guess.rooms,
            takeoffRoomNames: guess.names,
            takeoffFactor: D(guess.factor),
          }
        : {}),
      ...(l.note ? (input.notesToClient ? { clientNote: l.note } : { basis: l.note }) : {}),
      // a template is nobody's: what one client bought does not belong in it
      ...(input.target === "ESTIMATE" && l.clientMaterials ? { clientMaterialsCost: round2(l.clientMaterials) } : {}),
    };
    const typed = rate ? { overrideUnitPrice: rate, overrideReason: reason, overrideById: ctx.userId } : null;
    const line = item
      ? await priceCatalogLine(tx, { catalogItemId: item.id!, qty: l.qty }, pricing)
      : {
          line: {
            descriptionSnapshotAr: l.description,
            unitSnapshot: l.unitCode,
            pricingModeSnapshot: "FIXED" as const,
            qty: D(l.qty),
            missingPrice: !rate,
          },
          components: [],
        };
    // the sheet's price is what was agreed: it stays, marked as edited, where the catalog says otherwise
    const other = typed && !(item && rate!.eq(String(line.line.computedUnitPrice)));
    await insertLine(
      tx,
      versionId,
      sections.get(title)!,
      { ...line, line: { ...line.line, descriptionSnapshotAr: l.description, ...(other ? typed : {}) } },
      extra,
    );
  }
  return counts;
}

export async function importEstimate(ctx: Ctx, input: ImportInput, lines: ImportedLine[], fileName: string) {
  assertCan(ctx, "estimate.edit");
  if (input.addToCatalog) assertCan(ctx, "catalog.edit");
  if (!lines.length) throw Validation("مفيش بنود في الملف", [{ message: "ESTIMATE_EMPTY" }]);
  if (lines.some((l) => !l.unitCode)) throw Validation("في وحدات مش معروفة", [{ message: "IMPORT_UNKNOWN_UNIT" }]);
  const reason = `من ملف ${fileName}`.slice(0, 500);
  return db.$transaction(
    async (tx) => {
      let counts: Counts = { matched: 0, created: 0, custom: 0 };
      const fill = async (versionId: string) => {
        counts = await fillVersion(tx, ctx, versionId, input, lines, reason);
      };
      const base =
        input.target === "TEMPLATE"
          ? await templateIn(tx, ctx, input, fill)
          : await createEstimateIn(
              tx,
              ctx,
              {
                from: { kind: "blank" },
                title: input.title,
                clientId: input.clientId,
                regionId: input.regionId,
                areaM2: input.areaM2,
              },
              fill,
            );
      await log(tx, ctx, "estimate.import", "Estimate", base.estimateId, null, {
        file: fileName,
        lines: lines.length,
        ...counts,
      });
      return {
        estimateId: base.estimateId,
        versionId: base.versionId,
        versionNo: base.versionNo,
        lines: lines.length,
        ...counts,
      };
    },
    { timeout: 60_000 },
  );
}
