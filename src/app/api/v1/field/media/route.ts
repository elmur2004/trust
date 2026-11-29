import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { Validation } from "@/lib/errors";
import { ok, route } from "@/lib/http/route";
import { MAX_UPLOAD_BYTES } from "@/modules/media/process";
import { uploadImage } from "@/modules/media/service";

export const dynamic = "force-dynamic";

const fields = z.object({
  kind: z.enum(["PHOTO", "RECEIPT", "SIGNATURE"]), // selfies only come with a check-in
  projectId: z.string().min(1).max(64),
  clientMutationId: z.string().uuid().optional().nullable(),
  takenAt: z.iso.datetime({ offset: true }).optional().nullable(),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
});

/** POST /api/v1/field/media (multipart: file + fields) — one camera photo; 201, or 200 on replay. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_UPLOAD_BYTES + 64 * 1024) throw Validation("حجم الصورة مش مسموح", [{ message: "FILE_TOO_LARGE" }]);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw Validation("مفيش صورة", [{ message: "NOT_AN_IMAGE" }]);
  const f = fields.parse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "file")));
  const r = await uploadImage(ctx, { ...f, data: Buffer.from(await file.arrayBuffer()), mime: file.type });
  return ok(r, r.replay ? 200 : 201);
});
