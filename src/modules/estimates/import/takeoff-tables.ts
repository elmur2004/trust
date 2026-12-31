/**
 * Finds the tables of a take-off tab by their headings. An office draws them by hand: several side by side and under
 * each other, under headings of one or two rows, with a price list or the crew's account beside them.
 */
import { normalizeArabic } from "@/lib/arabic";

export type Kind =
  | "no"
  | "place"
  | "label"
  | "type"
  | "length"
  | "width"
  | "height"
  | "count"
  | "gross"
  | "deducted"
  | "net"
  | "ceiling"
  | "amount"
  | "floors"
  | "walls"
  | "edge"
  | "skirting"
  | "unit"
  | "price";

/** Letters in one spelling, without signs: "الكميه (م.ط)" → "الكميه م ط". */
export const plain = (s: string) =>
  normalizeArabic(s)
    .replace(/[^\p{L}\p{N}+%]+/gu, " ")
    .trim();

/** The first that fits says what a column holds. */
const HEADINGS: [Kind, RegExp][] = [
  ["price", /سعر|تكلف|ثمن|فيه|قيمه|مبلغ|نسبه|هالك|مصنعي|مستحق|(^| )(ج|جنيه|بالجنيه|egp|le)( |$)/i],
  ["unit", /^(ال)?وحده$/],
  ["no", /^(م|مسلسل|رقم|no)$/],
  ["place", /^(ال)?(فراغ( المعماري)?|مكان|واجهه|حيطه|موقع)$/],
  ["label", /^(ال)?(بيان|توصيف|وصف)( |$)/],
  ["type", /^نوع( |$)/],
  ["deducted", /^((ال)?خصم|مساحه الخصم)/],
  ["ceiling", /(^| )(ال)?(سقف|اسقف)$/],
  ["length", /^(ال)?طول( م)?$/],
  ["width", /^(ال)?عرض( م)?$/],
  ["height", /^(ال)?ارتفاع( م)?$/],
  ["gross", /^(ال)?(اضافه|جمله)$/],
  ["amount", /^(عدد (ال)?امتار|امتار|(ال)?كميه (م|بال)|(ال)?(مساحه|مسطح|محيط)( |$))/],
  ["count", /^(ال)?(عدد|كميه)$/],
  ["floors", /^(ال)?ارضيات( |$)/],
  ["walls", /^(ال)?حوايط( |$)/],
  ["edge", /^(ال)?شطف( |$)/],
  ["skirting", /^(ال)?وزر( |$)/],
  ["net", /^(ال)?(اجمالي|صافي)( |$)/],
];
const kindOf = (text: string | undefined): Kind | null => {
  const t = text && text.length <= 60 ? plain(text) : "";
  return t ? (HEADINGS.find(([, re]) => re.test(t))?.[0] ?? null) : null;
};

/** Two headings or more on a row: another table begins there, whatever it lists. */
export const isHeading = (row: string[]) => row.filter((x) => kindOf(x)).length > 1;

/** Bills and payments are listed by date and by supplier; what is measured has neither. */
const PAPERS = /^(ال)?(تاريخ|مورد|مستند)( |$)/;

const STARTS: Kind[] = ["no", "place", "label"];
export const isSize = (h: Head) => h.kind === "length" || h.kind === "width" || h.kind === "height";
/** Columns that are a quantity on their own, with their unit and name. */
export const QUANTITIES = {
  floors: { unitCode: "m2", nameAr: "أرضيات" },
  walls: { unitCode: "m2", nameAr: "حوائط" },
  edge: { unitCode: "lm", nameAr: "شطف" },
  skirting: { unitCode: "lm", nameAr: "وزر" },
} as const;
export type Quantity = keyof typeof QUANTITIES;
export const isQuantity = (h: Head): h is Head & { kind: Quantity } => h.kind in QUANTITIES;

export interface Head {
  col: number;
  kind: Kind;
  text: string;
}
export interface Table {
  row: number;
  /** Its first row of figures, and the row after the last. */
  body: number;
  end: number;
  from: number;
  to: number;
  heads: Head[];
  /** One column of figures for each kind of board, light or cornice, its name above its own sizes. */
  types: { name: string; heads: Head[] }[] | null;
}

export const at = (heads: Head[], kind: Kind) => heads.find((h) => h.kind === kind)?.col;

/** The tables whose headings stand on one row: a new one starts where a place or a description comes again. */
function groupsOf(row: string[]): Head[][] {
  const groups: Head[][] = [];
  row.forEach((text, col) => {
    const kind = kindOf(text);
    if (!kind) return;
    const last = groups.at(-1);
    const again = last && STARTS.includes(kind) && last.some((h) => !STARTS.includes(h.kind));
    // a table read from the left ends with its place column
    const closes = again && !last.some((h) => STARTS.includes(h.kind));
    if (!last || (again && !closes) || col - last.at(-1)!.col > 16) groups.push([{ col, kind, text }]);
    else last.push({ col, kind, text });
  });
  return groups;
}

/** The headings that stand in one run with the one at `col`, whatever they say. */
function headingsAround(row: string[], col: number): string[] {
  const filled = (c: number) => !!row[c]?.trim();
  let [from, to] = [col, col];
  while (filled(from - 1)) from--;
  while (filled(to + 1)) to++;
  return row.slice(from, to + 1);
}

function tableAt(rows: string[][], i: number, heads: Head[], end: number): Omit<Table, "end"> | null {
  const has = (...kinds: Kind[]) => heads.some((h) => kinds.includes(h.kind));
  const from = heads[0]!.col;
  if (headingsAround(rows[i] ?? [], from).some((x) => PAPERS.test(plain(x)))) return null;
  const under = (rows[i + 1] ?? []).flatMap((text, col): Head[] => {
    const kind = col >= from && col <= end ? kindOf(text) : null;
    return kind ? [{ col, kind, text }] : [];
  });
  const starts = heads.filter((h) => STARTS.includes(h.kind));
  if (has("place", "label")) {
    const sizes = under.filter((h) => isSize(h) || h.kind === "count" || h.kind === "net");
    if (sizes.length >= 4 && sizes.length === under.length) {
      const names = (rows[i] ?? []).flatMap((text, col) =>
        col >= sizes[0]!.col && col <= sizes.at(-1)!.col && text.trim() ? [{ col, name: text }] : [],
      );
      const types = names.map(({ col, name }, k) => ({
        name,
        heads: sizes.filter((h) => h.col >= col && h.col < (names[k + 1]?.col ?? Infinity)),
      }));
      return { row: i, body: i + 2, from, to: sizes.at(-1)!.col, heads, types };
    }
  }
  // floors, walls, edges and skirting of each room; the same words again are their prices
  const tiles = [heads, under].find((x) => x.filter(isQuantity).length >= 2);
  if (tiles && (has("place", "label") || (tiles === heads && starts.length))) {
    const own = tiles.filter((h, k) => isQuantity(h) && tiles.findIndex((x) => x.kind === h.kind) === k);
    const body = tiles === heads ? i + 1 : i + 2;
    return { row: i, body, from, to: own.at(-1)!.col, heads: [...starts, ...own], types: null };
  }
  const sizes = heads.filter(isSize).length;
  // a list of things with a unit and a price is an estimate or a purchase, not a take-off
  const measured = sizes > 0 || has("amount", "skirting") || (has("net") && !has("unit"));
  if (!(has("place", "label", "type") && measured) && !(sizes >= 2 && has("net", "amount"))) return null;
  return { row: i, body: i + 1, from, to: heads.at(-1)!.col, heads, types: null };
}

export function tablesOf(rows: string[][]): Table[] {
  const out: Omit<Table, "end">[] = [];
  rows.forEach((row, i) => {
    const groups = groupsOf(row);
    groups.forEach((heads, k) => {
      const end = (groups[k + 1]?.[0]!.col ?? Infinity) - 1;
      // the second row of a heading is not a table of its own
      if (out.some((t) => t.body - 1 === i && t.row < i && heads.at(-1)!.col >= t.from && heads[0]!.col <= t.to))
        return;
      const table = tableAt(rows, i, heads, end);
      if (table) out.push(table);
    });
  });
  return out.map((t) => ({
    ...t,
    end: out.find((x) => x.row > t.row && x.from <= t.to && t.from <= x.to)?.row ?? rows.length,
  }));
}

/** "حصر ورق الحائط في شقة م/ …" → "ورق الحائط"; "شقة م/ … … stretch ceiling حصر ال" → "stretch ceiling". */
function titleIn(text: string): string {
  const words = text
    .replace(/\s+/g, " ")
    .replace(/^\s*حصر\s+((كمي[ةه]|[أا]عمال|بند)\s+)?/, "")
    .replace(/\s*\(?\s*(م\s*2|م2|m2|m|م\.?\s?ط)\s*\)?\s*$/i, "");
  const tidy = (s: string) =>
    s
      .replace(/(حصر( ال)?|(^| )(في|لزوم|ل))\s*$/, "")
      .replace(/[\s\-–(]+$/, "")
      .trim();
  return (
    tidy(words.replace(/(^|\s+)(\d+\s*)?(ل?شق[ةه]|فيلا|موقع|[مد]\s*[/\-.]).*$/, "")) ||
    tidy(words.replace(/^(ل?شق[ةه]|فيلا)?\s*[مد]\s*[/\-.]\s*\S+(\s+[\u0600-\u06FF]+)?/, ""))
  );
}
/** The words above a table that say what it measures, without whose apartment it is. */
export function titleOf(rows: string[][], t: Table): string {
  for (let i = t.row; i >= Math.max(0, t.row - 6); i--) {
    const text = (rows[i] ?? [])
      .slice(Math.max(0, i === t.row ? t.from - 2 : t.from - 1), i === t.row ? t.from : t.to + 1)
      .find((x) => x.trim().length > 3 && !/^[\d.,\s]+$/.test(x) && kindOf(x) === null);
    const title = text && titleIn(text).slice(0, 60);
    if (title && !/^(ال)?(كميات|اعمال|أعمال)$/.test(title)) return title;
  }
  return "";
}
