/** Browser side of `POST /api/media/upload`: one attachment, shrunk first when it is a big photo. Browser-only. */
import type { ActionResult } from "@/lib/actions/define-action";

export type UploadKind = "PHOTO" | "RECEIPT" | "DOCUMENT";
/** What the file belongs to (at most one). A receipt that will be linked later (a supplier bill) has none. */
export interface UploadTarget {
  projectId?: string;
  clientId?: string;
  siteVisitId?: string;
}

/** The picker lists these so an iPhone hands over a JPEG instead of a HEIC file the server can't read. */
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
export const DOCUMENT_ACCEPT = ".pdf,.xlsx,.docx,.dwg";

const MAX_SIDE = 2560; // the server stores nothing larger

/** A phone photo is 4–8 MB; the server keeps 2560 px, so send that (falls back to the original file). */
export async function shrinkImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600_000) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

export async function uploadMedia(
  file: File,
  opts: { kind: UploadKind; target?: UploadTarget; clientMutationId: string; fromLibrary?: boolean },
): Promise<ActionResult<{ mediaId: string; kind: UploadKind }>> {
  const blob = await shrinkImage(file);
  const form = new FormData();
  form.set("file", new File([blob], file.name, { type: blob.type || file.type }));
  form.set("kind", opts.kind);
  for (const [k, v] of Object.entries(opts.target ?? {})) if (v) form.set(k, v);
  form.set("clientMutationId", opts.clientMutationId);
  if (opts.fromLibrary !== undefined) form.set("fromLibrary", String(opts.fromLibrary));
  try {
    const res = await fetch("/api/media/upload", { method: "POST", body: form });
    const body = (await res.json().catch(() => null)) as ActionResult<{ mediaId: string; kind: UploadKind }> | null;
    return body ?? { ok: false, code: res.status === 413 ? "FILE_TOO_LARGE" : "INTERNAL", messageAr: "" };
  } catch {
    return { ok: false, code: "OFFLINE", messageAr: "" };
  }
}
