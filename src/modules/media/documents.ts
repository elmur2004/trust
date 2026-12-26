/**
 * Documents people attach (contracts, drawings, sheets): the type is decided by the file's own bytes, never by the
 * name or the mime the browser sent. Only these leave the server, always as a download.
 */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024; // nginx allows 25 MB per request

export const DOCUMENT_TYPES = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  dwg: "image/vnd.dwg",
} as const;
export type DocumentExt = keyof typeof DOCUMENT_TYPES;

/** For `<input accept>`. */
export const DOCUMENT_ACCEPT = ".pdf,.xlsx,.docx,.dwg";

/** The document's real type, or null when it is not one we accept (macros are refused too). */
export function sniffDocument(data: Buffer): DocumentExt | null {
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  // AutoCAD drawings start with their version: AC1015 (2000) … AC1032 (2018+)
  if (/^AC10\d\d$/.test(data.subarray(0, 6).toString("latin1"))) return "dwg";
  if (data.length > 4 && data.readUInt32LE(0) === 0x04034b50) {
    // an Office file is a zip whose entry names are stored in plain text
    if (!data.includes("[Content_Types].xml") || data.includes("vbaProject.bin")) return null;
    if (data.includes("xl/workbook.xml")) return "xlsx";
    if (data.includes("word/document.xml")) return "docx";
  }
  return null;
}

/** A name that is safe to show and to download: no path, no control or bidi characters, the real extension. */
export function cleanFileName(name: string | null | undefined, ext: string): string {
  const base = (name ?? "")
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069"<>|:*?]/g, "")
    .replace(/\.[^.]{1,8}$/, "")
    .trim()
    .slice(0, 100);
  return `${base || "file"}.${ext}`;
}

/** `Content-Disposition` for a download with an Arabic (or any) name. */
export const attachmentHeader = (fileName: string) =>
  `attachment; filename="${fileName.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
