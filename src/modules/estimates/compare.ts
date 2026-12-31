/** What changed between two versions of an estimate, line by line (the office's "التخفيضات" sheet). Pure. */
import { normalizeArabic } from "@/lib/arabic";
import { D, moneyDiff, sum, type Decimal, type DecimalLike } from "@/lib/money";

export interface VersionLine {
  id: string;
  /** The same in every version of the estimate (EstimateLine.lineKey, or the line's own id). */
  key: string;
  section: string;
  description: string;
  unit: string;
  qty: DecimalLike;
  unitPrice: DecimalLike;
  lineTotal: DecimalLike;
  basis: string | null;
}

export interface VersionSide {
  lines: VersionLine[];
  directCost: DecimalLike;
  supervisionAmount: DecimalLike;
  discountAmount: DecimalLike;
  taxAmount: DecimalLike;
  grandTotal: DecimalLike;
}

export type Change = "same" | "qty" | "price" | "both" | "new" | "removed";

export interface CompareRow {
  change: Change;
  before: VersionLine | null;
  after: VersionLine | null;
  /** Positive = the newer version is cheaper on this line. */
  saving: Decimal;
}

const changeOf = (a: VersionLine, b: VersionLine): Change => {
  const qty = !D(a.qty).eq(D(b.qty));
  const price = !D(a.unitPrice).eq(D(b.unitPrice));
  return qty && price ? "both" : qty ? "qty" : price ? "price" : "same";
};

export function compareVersions(before: VersionSide, after: VersionSide) {
  const pairs = new Map<string, VersionLine>(); // after line id → before line
  const left = new Map(before.lines.map((l) => [l.key, l]));
  for (const b of after.lines) {
    const a = left.get(b.key);
    if (a) {
      pairs.set(b.id, a);
      left.delete(b.key);
    }
  }
  // versions made before lines carried a key: the same words and unit are the same line
  const words = (l: VersionLine) => `${normalizeArabic(l.description)}|${l.unit}`;
  for (const b of after.lines) {
    if (pairs.has(b.id)) continue;
    const a = [...left.values()].find((x) => words(x) === words(b));
    if (a) {
      pairs.set(b.id, a);
      left.delete(a.key);
    }
  }
  const rows: CompareRow[] = [
    ...after.lines.map((b): CompareRow => {
      const a = pairs.get(b.id) ?? null;
      return a
        ? { change: changeOf(a, b), before: a, after: b, saving: moneyDiff(a.lineTotal, b.lineTotal) }
        : { change: "new", before: null, after: b, saving: moneyDiff("0", b.lineTotal) };
    }),
    ...[...left.values()].map((a): CompareRow => ({
      change: "removed",
      before: a,
      after: null,
      saving: moneyDiff(a.lineTotal, "0"),
    })),
  ];
  return {
    rows,
    works: sum(rows.map((r) => r.saving)),
    supervision: moneyDiff(before.supervisionAmount, after.supervisionAmount),
    /** A bigger discount saves the client money. */
    discount: moneyDiff(after.discountAmount, before.discountAmount),
    tax: moneyDiff(before.taxAmount, after.taxAmount),
    total: moneyDiff(before.grandTotal, after.grandTotal),
  };
}
