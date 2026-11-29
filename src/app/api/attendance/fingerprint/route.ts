import { requireCtx } from "@/lib/auth/session";
import { Validation } from "@/lib/errors";
import { ok, route } from "@/lib/http/route";
import { commitFingerprint, previewFingerprint } from "@/modules/attendance/fingerprint";

export const dynamic = "force-dynamic";

const MAX = 10 * 1024 * 1024;

/** POST /api/attendance/fingerprint?mode=preview|commit (multipart `file`: XLSX or CSV export of the device). */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  if (Number(req.headers.get("content-length") ?? "0") > MAX + 64 * 1024)
    throw Validation("الملف كبير", [{ message: "FILE_TOO_LARGE" }]);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw Validation("اختار ملف", [{ message: "VALIDATION" }]);
  const buf = Buffer.from(await file.arrayBuffer());
  const mode = new URL(req.url).searchParams.get("mode") === "commit" ? "commit" : "preview";
  return ok(
    mode === "commit" ? await commitFingerprint(ctx, buf, file.name) : await previewFingerprint(ctx, buf, file.name),
  );
});
