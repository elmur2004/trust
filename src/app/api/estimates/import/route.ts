import { z } from "zod";
import { assertCan, can } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { isDomainError, Validation } from "@/lib/errors";
import { ok, route } from "@/lib/http/route";
import { listUnits } from "@/modules/catalog/repo";
import { findTable, MAX_IMPORT_ROWS, parseEstimate, readWorkbook } from "@/modules/estimates/import/parse";
import { importEstimate, matchLines } from "@/modules/estimates/import/service";
import { parseTakeoff } from "@/modules/estimates/import/takeoff-parse";
import { importInput } from "@/modules/estimates/schema";

export const dynamic = "force-dynamic";

// an office's workbook carries its photos and drawings (17 MB for one apartment): only the cells are read
const MAX_BYTES = 40 * 1024 * 1024;

const view = z.object({
  sheet: z.string().max(200).optional(),
  units: z.string().max(4000).optional(),
  /** Rows of the sheet the person left out, as a JSON list. */
  leave: z
    .string()
    .max(20_000)
    .default("[]")
    .transform((s, ctx) => {
      try {
        return z.array(z.number().int().positive()).parse(JSON.parse(s));
      } catch {
        ctx.addIssue({ code: "custom", message: "INVALID" });
        return z.NEVER;
      }
    }),
  commit: z.enum(["0", "1"]).default("0"),
});

/**
 * POST /api/estimates/import (multipart: file, sheet?, units?, commit, leave? and the new estimate's fields on commit).
 * Reads a workbook as an estimate (lines with prices), as a take-off (rooms and measure sheets), or both, and says which
 * of them it is. Stateless: the page sends the file again to commit an estimate, so what is written is what was read; a
 * take-off is only read here, the take-off page saves it. Route handlers are not covered by defineAction → assertCan.
 */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  assertCan(ctx, "estimate.edit");
  const tooLarge = () => Validation("الملف أكبر من 40 ميجا", [{ message: "IMPORT_FILE_TOO_LARGE" }]);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) throw tooLarge();
  const fd = await req.formData();
  const file = fd.get("file");
  if (!(file instanceof File)) throw Validation("ارفع ملف", [{ message: "IMPORT_NO_FILE" }]);
  if (file.size > MAX_BYTES) throw tooLarge();
  const name = file.name.toLowerCase();
  const badType = () => Validation("الملف لازم يكون xlsx أو csv", [{ message: "IMPORT_BAD_TYPE" }]);
  if (!name.endsWith(".xlsx") && !name.endsWith(".csv")) throw badType();
  const buf = await file.arrayBuffer();
  if (name.endsWith(".xlsx")) {
    const b = new Uint8Array(buf.slice(0, 4));
    if (!(b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04)) throw badType();
  }
  const fields = Object.fromEntries([...fd.entries()].filter(([k]) => k !== "file"));
  const v = view.parse(fields);

  const sheets = await readWorkbook(buf, name).catch((e: unknown) => {
    throw isDomainError(e) ? e : Validation("مش قادر أقرا الملف", [{ message: "IMPORT_UNREADABLE" }]);
  });
  // what is hidden in Excel is often left over from another client's file
  const open = sheets.filter((s) => !s.hidden);
  const tables = (open.length ? open : sheets).flatMap((s) => {
    const table = findTable(s.rows);
    return table ? [{ sheet: s, table }] : [];
  });
  const units = (await listUnits(ctx)).map((u) => ({ code: u.code, nameAr: u.nameAr }));
  let unitMap: Record<string, string> = {};
  if (v.units)
    try {
      unitMap = z.record(z.string(), z.string().max(20)).parse(JSON.parse(v.units));
    } catch {
      throw Validation("الوحدات غير صحيحة", [{ message: "IMPORT_UNKNOWN_UNIT" }]);
    }
  for (const code of Object.values(unitMap))
    if (!units.some((u) => u.code === code))
      throw Validation("الوحدات غير صحيحة", [{ message: "IMPORT_UNKNOWN_UNIT" }]);
  const parsed = tables
    .map((t) => ({ ...t, out: parseEstimate(t.sheet.rows, t.table, units, unitMap, t.sheet.unseen) }))
    .filter((t) => t.out.lines.length);
  // the estimate is the sheet with the most lines unless another was picked
  const chosen =
    parsed.find((p) => p.sheet.name === v.sheet) ??
    parsed.reduce<(typeof parsed)[number] | null>(
      (a, b) => (a && a.out.lines.length >= b.out.lines.length ? a : b),
      null,
    );
  if (chosen && chosen.sheet.rows.length > MAX_IMPORT_ROWS)
    throw Validation("الملف كبير أوي", [{ message: "IMPORT_TOO_MANY_LINES" }]);

  const noTable = () => Validation("مفيش جدول مقايسة ولا كشوف حصر في الملف", [{ message: "IMPORT_NO_TABLE" }]);
  if (v.commit === "1") {
    if (!chosen) throw noTable();
    const leave = new Set(v.leave);
    const lines = chosen.out.lines.filter((l) => !leave.has(l.row));
    return ok(await importEstimate(ctx, importInput.parse(fields), lines, file.name));
  }
  const read = parseTakeoff(sheets);
  const measured = read.rooms.length + read.sheets.reduce((n, s) => n + s.rows.length, 0);
  if (!chosen && !measured) throw noTable();
  const known = chosen ? await matchLines(ctx, chosen.out.lines) : [];
  return ok({
    kind: (chosen?.out.lines.length ?? 0) >= measured ? ("ESTIMATE" as const) : ("TAKEOFF" as const),
    takeoff: measured ? read : null,
    estimate: chosen && {
      sheets: parsed.map((p) => ({ name: p.sheet.name, lines: p.out.lines.length })),
      sheet: chosen.sheet.name,
      lines: chosen.out.lines.map((l, i) => ({ ...l, known: known[i]! })),
      skipped: chosen.out.skipped,
      unknownUnits: chosen.out.unknownUnits,
      units,
      canAddToCatalog: can(ctx, "catalog.edit"),
    },
  });
});
