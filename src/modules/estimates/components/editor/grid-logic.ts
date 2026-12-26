/** The line grid's decisions, free of React: pasting a column, saving a typed quantity, reordering. */
import { normalizeNumberInput } from "@/lib/digits";
import { D } from "@/lib/money";

const QTY = /^\d+(\.\d{1,3})?$/;

/**
 * A pasted Excel column, one value per line from the focused one downwards. A blank cell leaves its line alone (it
 * never shifts the values below it). `dropped` counts values that ran past the section's last line. Null = not a column.
 */
export function planPaste(text: string, lineIds: string[]) {
  const cells = text
    .replace(/\r/g, "")
    .replace(/\n+$/, "")
    .split("\n")
    .map((r) => normalizeNumberInput(r.split("\t")[0] ?? ""));
  if (cells.length < 2) return null;
  const rows = cells.slice(0, lineIds.length).flatMap((qty, i) => (qty ? [{ lineId: lineIds[i]!, qty }] : []));
  return { rows, dropped: cells.slice(lineIds.length).filter(Boolean).length };
}

/**
 * What to do with the text of a quantity field when it is left. `saved` is the server's value, `inflight` the value
 * already sent and not answered yet.
 */
export function qtyCommit(input: string, saved: string, inflight: string | null) {
  const value = normalizeNumberInput(input);
  if (value === "") return { kind: "empty" as const };
  if (!QTY.test(value) || D(value).isZero()) return { kind: "invalid" as const };
  if (D(value).eq(inflight ?? saved)) return { kind: "same" as const };
  return { kind: "save" as const, value };
}

/** `ids` with `id` swapped one step up (-1) or down (+1); null when it is already at that end. */
export function moveId(ids: string[], id: string, step: -1 | 1) {
  const i = ids.indexOf(id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}
