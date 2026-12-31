/** The words and figures of a take-off workbook: what a cell says, and one row of a list as a row of a measure sheet. */
import { normalizeNumberInput } from "@/lib/digits";
import { D, round3, sum, ZERO, type Decimal } from "@/lib/money";
import { evalSum } from "@/lib/typed-sum";
import { sheetQty, sizesOf, type SheetRow } from "../takeoff";
import { at, isSize, plain, type Head } from "./takeoff-tables";

export interface FileRow {
  place: string | null;
  label: string | null;
  deduct: boolean;
  count: string | null;
  length: string | null;
  width: string | null;
  height: string | null;
}
/** The rows of a sheet whose sizes don't give the figure written beside them. */
export interface TypedOver {
  places: string[];
  file: Decimal;
  ours: Decimal;
}

export const SUMMARY = /^(ال)?(اجمال|مجموع|صافي)/;
/** Days of labour, payments and goods are lists too, but nothing on the drawing is measured by them. */
export const NOT_MEASURED = /يوميات|دفعات|بضاع|خامات|(^| )مون( |$)|ملخص|تاسيس/;
/** The money of a table under its total: its price, who is paid what, and the days they worked. */
export const MONEY = /سعر|تكلف|مستحق|مصنعي|مبلغ|دفعات|واصل|متبقي|يوميات/;
export const TAKEN_AWAY = /^(ال|ي)?خصم/;
const LEVEL =
  /(^| )(ال)?(دور|طابق|بدروم|روف|سطح|ميزانين)( |$)|^(ال)?(ارضي|اول|ثاني|ثالث|رابع|خامس|سادس|متكرر)( (علوي|متكرر))?$/;
const BEFORE_LEVEL = /^.*?(?=(^|[\s\-–:(])(ال)?(دور|طابق|بدروم|روف|سطح|ميزانين)($|[\s\-–:)]))/;
/** The floor a heading or a tab names, without what else it says: "ثانيا - محارة الدور الأول" → "الدور الأول". */
export function levelOf(text: string) {
  if (text.length > 40 || !LEVEL.test(plain(text))) return null;
  const whole = text.replace(/\s+/g, " ").trim();
  const named = whole.replace(BEFORE_LEVEL, "").replace(/^[\s\-–:(]+/, "");
  // "صواعد الدور" says which only as a whole
  return /^(ال)?(دور|طابق)$/.test(named) ? whole : named;
}
/** "فيلا 2 خلفي" → "فيلا 2": which of the buildings or flats a tab or a table is about. */
const UNIT =
  /^(ال)?(فيلا|شقه|وحده|نموذج|مبني|عماره|بلوك|برج)( رقم)? (\d{1,4}|[a-z]|(ال)?(اول|اولي|ثاني|ثانيه|ثالث|ثالثه|رابع|رابعه))( |$)/i;
export const unitOf = (text: string) => {
  const words = UNIT.exec(plain(spaced(text)))?.[0]
    .trim()
    .split(" ").length;
  return words ? spaced(text).split(" ").slice(0, words).join(" ") : null;
};
/** The trades one flat is measured for again and again. */
const TRADES = [/محار|بياض/, /دهان|نقاش/, /جبس/, /سيراميك|بورسلين|بلاط/, /باركيه/, /مباني|طوب/, /ورق/];
export const tradeOf = (title: string) => TRADES.findIndex((re) => re.test(plain(title)));

/** "2.4", "٢٫٤", "12.5م2", "3+4.2" → three decimals; words, percentages and centimetres are not figures. */
export function figure(text: string | undefined): Decimal | null {
  const t = normalizeNumberInput((text ?? "").replace(/(م2|م٢|م3|متر|م|m2|m)\s*$/i, ""));
  if (/^-?\d+(\.\d+)?$/.test(t)) return round3(t);
  const v = evalSum(text ?? "");
  return v === null ? null : D(v);
}
export const some = (x: Decimal | null | undefined): x is Decimal => !!x && !x.isZero();
export const str = (x: Decimal | null | undefined) => x?.toString() ?? null;
export const text = (x: Decimal) => round3(x).toString();
export const tidy = (s: string | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;
export const spaced = (s: string) =>
  s
    .replace(/([\u0600-\u06FF])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
/** Equal but for the rounding of the file. */
export const near = (a: Decimal, b: Decimal) =>
  a
    .minus(b)
    .abs()
    .lte(D("0.02").plus(b.abs().times("0.0005")));
/** A total nobody wrote a word beside: what stands above it comes to it, give or take the rounding of a hand. */
export const isSumOf = (value: Decimal, sums: Decimal[], rows: number) =>
  sums.some((x) => near(value, x) || (rows > 1 && value.minus(x).abs().lte(x.abs().times("0.02"))));
export const join = (...parts: (string | null)[]) => tidy(parts.filter(Boolean).join(" · "), 120);

export const rowOf = (r: Partial<FileRow>): FileRow => ({
  place: null,
  label: null,
  deduct: false,
  count: null,
  length: null,
  width: null,
  height: null,
  ...r,
});
export const totalOf = (rows: FileRow[], unitCode: string) => sheetQty(rows as SheetRow[], unitCode);
/** One figure: what the file typed, whatever its sizes give. */
export const alone = (value: Decimal, unitCode: string): Partial<FileRow> => ({
  deduct: value.isNegative(),
  [sizesOf(unitCode).length ? "length" : "count"]: str(value.abs()),
});

/**
 * Number × sizes when they give the total written beside them; that total alone when they don't, with what the sizes
 * give (`sizes`) to be shown. A minus on any of them takes the row away; a row numbered 0 is no row.
 */
export function measuredRow(
  sizes: (Decimal | null)[],
  count: Decimal | null,
  written: Decimal | null,
  unitCode: string,
): { row: Partial<FileRow>; sizes?: Decimal } | null {
  const fields = sizesOf(unitCode);
  if ((written ?? count)?.isZero()) return null;
  if (!fields.length) return written || count ? { row: alone((written ?? count)!, unitCode) } : null;
  const filled = sizes.filter(some).slice(0, fields.length);
  if (!written && !filled.length) return null;
  const complete = filled.length > 0 && filled.length === sizes.length;
  const signed = filled.reduce((a, x) => a.times(x), some(count) ? count : D("1"));
  const product = signed.abs();
  const sized = (n: Decimal | null): Partial<FileRow> => ({
    ...Object.fromEntries(filled.map((x, i) => [fields[i]!, x.abs().toString()])),
    count: some(n) ? str(n.abs()) : null,
    deduct: (written ?? signed).isNegative(),
  });
  if (!written) return { row: sized(count) };
  const said = written.abs();
  if (complete && near(product, said)) return { row: sized(count) };
  // both faces of a door, two windows alike: the number is in the formula only
  const times = complete ? said.div(product).round() : ZERO;
  if ((count === null || count.abs().eq(1)) && times.gte(2) && times.lte(20) && near(times.times(product), said))
    return { row: sized(times) };
  return { row: alone(written, unitCode), ...(complete ? { sizes: product } : {}) };
}

/** Gathers the rows of one sheet that are typed over: one word about them all, not one for each. */
export function overOf() {
  const x: TypedOver = { places: [], file: ZERO, ours: ZERO };
  return {
    see: (place: string | null, m: { sizes?: Decimal }, file: Decimal | null) => {
      if (!m.sizes || !file) return;
      x.places.push(place ?? "");
      [x.file, x.ours] = [x.file.plus(file.abs()), x.ours.plus(m.sizes)];
    },
    found: () => (x.places.length ? x : undefined),
  };
}

const PIPES = /فريون|مواسير|وزر|كرانيش|كورنيش|حلي|طولي/;
export function unitFor(heads: Head[], context: string): string {
  const said = plain(
    heads
      .filter((h) => h.kind === "net" || h.kind === "amount")
      .map((h) => h.text)
      .join(" "),
  );
  const sizes = heads.filter(isSize).length;
  if (/م ?ط( |$)|طولي/.test(said)) return "lm";
  if (/م ?3( |$)|مكعب|تكعيب/.test(said)) return "m3";
  if (/م ?2( |$)|مساحه|مسطح/.test(said)) return "m2";
  if (sizes) return ["lm", "m2", "m3"][sizes - 1]!;
  if (/امتار/.test(said)) return PIPES.test(plain(context)) ? "lm" : "m2";
  return at(heads, "amount") === undefined ? "pcs" : "m2";
}
