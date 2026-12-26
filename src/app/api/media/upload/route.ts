import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { Validation } from "@/lib/errors";
import { ok, route } from "@/lib/http/route";
import { MAX_DOCUMENT_BYTES } from "@/modules/media/documents";
import { uploadFile } from "@/modules/media/service";

export const dynamic = "force-dynamic";

const target = z.string().min(1).max(64).optional().nullable();
const fields = z.object({
  kind: z.enum(["PHOTO", "RECEIPT", "DOCUMENT"]),
  projectId: target,
  clientId: target,
  siteVisitId: target,
  clientMutationId: z.string().uuid().optional().nullable(),
  fromLibrary: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
});

/**
 * POST /api/media/upload (multipart: file + kind + at most one of projectId, clientId, siteVisitId) — one attachment
 * for the staff app or the portal: `{ mediaId, kind }`, 201 (200 on replay). The record that uses it links it.
 */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_DOCUMENT_BYTES + 64 * 1024) throw Validation("حجم الملف مش مسموح", [{ message: "FILE_TOO_LARGE" }]);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw Validation("مفيش ملف", [{ message: "FILE_REQUIRED" }]);
  const f = fields.parse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "file")));
  const r = await uploadFile(ctx, {
    ...f,
    data: Buffer.from(await file.arrayBuffer()),
    mime: file.type,
    fileName: file.name,
  });
  return ok(r, r.replay ? 200 : 201);
});
