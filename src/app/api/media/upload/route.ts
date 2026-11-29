import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { Forbidden, Validation } from "@/lib/errors";
import { ok, route } from "@/lib/http/route";
import { MAX_UPLOAD_BYTES } from "@/modules/media/process";
import { uploadImage } from "@/modules/media/service";

export const dynamic = "force-dynamic";

const fields = z.object({
  kind: z.enum(["PHOTO", "RECEIPT"]),
  projectId: z.string().min(1).max(64),
  clientMutationId: z.string().uuid().optional().nullable(),
});

/** POST /api/media/upload (multipart: file + kind + projectId) — staff photos for chat and payment receipts. */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  if (ctx.role === "CLIENT") throw Forbidden();
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_UPLOAD_BYTES + 64 * 1024) throw Validation("حجم الصورة مش مسموح", [{ message: "FILE_TOO_LARGE" }]);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw Validation("مفيش صورة", [{ message: "NOT_AN_IMAGE" }]);
  const f = fields.parse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "file")));
  const r = await uploadImage(ctx, { ...f, data: Buffer.from(await file.arrayBuffer()), mime: file.type });
  return ok(r, r.replay ? 200 : 201);
});
