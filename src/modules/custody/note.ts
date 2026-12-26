/** A spend's note keeps why there is no receipt after the engineer's own words. Pure: safe in the browser. */
const MARK = "بدون فاتورة: ";

export const joinNote = (note: string | null | undefined, noReceiptReason: string | null | undefined) =>
  [note, noReceiptReason ? `${MARK}${noReceiptReason}` : null].filter(Boolean).join(" — ") || null;

export function splitNote(text: string | null) {
  const at = text?.lastIndexOf(MARK) ?? -1;
  if (!text || at < 0) return { note: text ?? "", noReceiptReason: "" };
  return { note: text.slice(0, at).replace(/ — $/, ""), noReceiptReason: text.slice(at + MARK.length) };
}
