import { z } from "zod";
import { assertCan } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { Validation } from "@/lib/errors";
import { ok, route } from "@/lib/http/route";
import { addPhoto } from "@/modules/estimates/photo-service";
import { getEditor } from "@/modules/estimates/repo";
import { zId } from "@/modules/estimates/schema";
import { MAX_UPLOAD_BYTES } from "@/modules/media/process";

export const dynamic = "force-dynamic";

const fields = z.object({ sectionId: zId.optional(), clientMutationId: z.string().uuid() });

/**
 * POST /api/estimates/:versionId/photos (multipart: file, clientMutationId, sectionId?) — one picture for the client's
 * document, on the cover when no section is named; answers `{ editor }`, the page's fresh data.
 */
export const POST = route<{ versionId: string }>(async (req, { params }) => {
  const ctx = await requireCtx();
  assertCan(ctx, "estimate.edit");
  const { versionId } = await params;
  if (Number(req.headers.get("content-length") ?? "0") > MAX_UPLOAD_BYTES + 64 * 1024)
    throw Validation("حجم الصورة مش مسموح", [{ message: "FILE_TOO_LARGE" }]);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw Validation("مفيش ملف", [{ message: "FILE_REQUIRED" }]);
  const { sectionId, clientMutationId } = fields.parse({
    sectionId: form.get("sectionId") ?? undefined,
    clientMutationId: form.get("clientMutationId"),
  });
  const added = await addPhoto(ctx, {
    versionId,
    sectionId: sectionId ?? null,
    clientMutationId,
    data: Buffer.from(await file.arrayBuffer()),
    mime: file.type,
  });
  return ok({ editor: await getEditor(ctx, added.versionId) });
});
