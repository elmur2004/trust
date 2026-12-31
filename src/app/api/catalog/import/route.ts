import { createHash } from "node:crypto";
import { z } from "zod";
import { assertCan } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { isDomainError, Validation } from "@/lib/errors";
import { ok, route } from "@/lib/http/route";
import { autoMap, FIELDS, IMPORT_KINDS, mapRows, readSheet, type Mapping } from "@/modules/catalog/import/parse";
import { runImport } from "@/modules/catalog/import/service";

export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024;

const form = z.object({
  kind: z.enum(IMPORT_KINDS),
  mapping: z.string().max(4000).optional(),
  commit: z.enum(["0", "1"]).default("0"),
  validOnly: z.enum(["0", "1"]).default("0"),
});

/**
 * POST /api/catalog/import (multipart: file, kind, mapping?, commit, validOnly). Stateless: the wizard re-sends the
 * file for every dry run and for the commit. Route handlers are not covered by defineAction → assertCan here.
 */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  assertCan(ctx, "catalog.edit");
  // refuse oversized bodies before buffering them (nginx caps at 25 MB; the import limit is 5 MB)
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024)
    throw Validation("الملف أكبر من 5 ميجا", [{ message: "IMPORT_TOO_LARGE" }]);
  const fd = await req.formData();
  const file = fd.get("file");
  if (!(file instanceof File)) throw Validation("ارفع ملف", [{ message: "IMPORT_NO_FILE" }]);
  if (file.size > MAX_BYTES) throw Validation("الملف أكبر من 5 ميجا", [{ message: "IMPORT_TOO_LARGE" }]);
  const name = file.name.toLowerCase();
  if (!name.endsWith(".xlsx") && !name.endsWith(".csv"))
    throw Validation("الملف لازم يكون xlsx أو csv", [{ message: "IMPORT_BAD_TYPE" }]);
  const input = form.parse(Object.fromEntries([...fd.entries()].filter(([k]) => k !== "file")));
  const buf = await file.arrayBuffer();
  // xlsx is a zip: check the magic bytes, not only the extension
  if (name.endsWith(".xlsx")) {
    const b = new Uint8Array(buf.slice(0, 4));
    if (!(b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04))
      throw Validation("الملف لازم يكون xlsx أو csv", [{ message: "IMPORT_BAD_TYPE" }]);
  }

  let sheet;
  try {
    sheet = await readSheet(buf, name);
  } catch (e) {
    if (isDomainError(e)) throw e;
    if (e instanceof Error && e.message === "TOO_MANY_ROWS")
      throw Validation("الملف فيه أكتر من 5000 صف", [{ message: "IMPORT_TOO_MANY_ROWS" }]);
    throw Validation("مش قادر أقرا الملف", [{ message: "IMPORT_UNREADABLE" }]);
  }
  let mapping: Mapping = autoMap(input.kind, sheet.headers);
  if (input.mapping) {
    let raw: unknown;
    try {
      raw = JSON.parse(input.mapping);
    } catch {
      throw Validation("ربط الأعمدة غير صحيح", [{ message: "IMPORT_COLUMN_MISSING" }]);
    }
    mapping = z.record(z.string(), z.number().int().min(0).max(200).nullable()).parse(raw);
  }
  const parsed = mapRows(input.kind, sheet, mapping);
  const summary = await runImport(ctx, {
    kind: input.kind,
    rows: parsed.rows,
    parseErrors: parsed.errors,
    totalRows: sheet.rows.length,
    commit: input.commit === "1",
    validOnly: input.validOnly === "1",
  });
  return ok({
    fileHash: createHash("sha256").update(Buffer.from(buf)).digest("hex").slice(0, 16),
    headers: sheet.headers,
    fields: FIELDS[input.kind].map((f) => ({ key: f.key, required: f.required })),
    mapping,
    preview: sheet.rows.slice(0, 5),
    summary,
  });
});
