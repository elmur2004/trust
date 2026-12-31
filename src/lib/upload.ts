/** Browser side of the routes that take a file (`POST /api/media/upload` first), a big photo shrunk first. Browser-only. */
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

/** Posts a form with a file to one of the app's own routes. */
export async function sendForm<T>(url: string, form: FormData): Promise<ActionResult<T>> {
  try {
    const res = await fetch(url, { method: "POST", body: form });
    const body = (await res.json().catch(() => null)) as ActionResult<T> | null;
    return body ?? { ok: false, code: res.status === 413 ? "FILE_TOO_LARGE" : "INTERNAL", messageAr: "" };
  } catch {
    return { ok: false, code: "OFFLINE", messageAr: "" };
  }
}

/** The picture of a form, no larger than what the server keeps of it. */
export async function setImage(form: FormData, file: File) {
  const blob = await shrinkImage(file);
  form.set("file", new File([blob], file.name, { type: blob.type || file.type }));
}

export async function uploadMedia(
  file: File,
  opts: { kind: UploadKind; target?: UploadTarget; clientMutationId: string; fromLibrary?: boolean },
): Promise<ActionResult<{ mediaId: string; kind: UploadKind }>> {
  const form = new FormData();
  await setImage(form, file);
  form.set("kind", opts.kind);
  for (const [k, v] of Object.entries(opts.target ?? {})) if (v) form.set(k, v);
  form.set("clientMutationId", opts.clientMutationId);
  if (opts.fromLibrary !== undefined) form.set("fromLibrary", String(opts.fromLibrary));
  return sendForm("/api/media/upload", form);
}
