/** The part of a take-off workbook where rooms and façades are measured wall by wall. */
import { D, sum, ZERO, type Decimal } from "@/lib/money";
import { kindOfName } from "../room-words";
import type { OpeningKind, RoomKind } from "../takeoff";
import { arabicRoomName } from "./room-names";
import {
  figure,
  levelOf,
  MONEY,
  near,
  rowOf,
  some,
  str,
  SUMMARY,
  TAKEN_AWAY,
  text,
  tidy,
  type FileRow,
} from "./takeoff-rows";
import { at, isSize, plain, type Table } from "./takeoff-tables";

export interface FileRoom {
  nameAr: string;
  level: string | null;
  kind: RoomKind;
  length: string | null;
  width: string | null;
  height: string | null;
  floorArea: string | null;
  perimeter: string | null;
  wallExtra: string;
  openings: { kind: OpeningKind; count: number; width: string; height: string }[];
}
interface Wall extends FileRow {
  value: Decimal;
  sizes: (Decimal | null)[];
}
interface Block {
  place: string;
  level: string | null;
  walls: Wall[];
  ceiling: Decimal | null;
}
const wallsOf = (blocks: Block[]) =>
  sum(blocks.flatMap((b) => b.walls.map((w) => (w.deduct ? w.value.neg() : w.value))));

/** Rows under the name of a room or a façade: its walls, what is taken from them, then the total of it. */
export function blocksOf(rows: string[][], t: Table, tabLevel: string | null) {
  const cell = (r: string[], kind: "place" | "label", max: number) => {
    const col = at(t.heads, kind);
    return col === undefined ? null : tidy(r[col], max);
  };
  const read = (r: string[], kind: "count" | "gross" | "deducted" | "net" | "ceiling") => {
    const col = at(t.heads, kind);
    return col === undefined ? null : figure(r[col]);
  };
  const sizeCols = t.heads.filter(isSize).map((h) => h.col);
  const used = new Set(t.heads.map((h) => h.col));
  const number = at(t.heads, "no");
  const blocks: Block[] = [];
  const totals: { of: Block[]; net: Decimal | null; ceiling: Decimal | null }[] = [];
  let level = tabLevel;
  let open: Block[] = [];
  const summed = (r: string[]) => r.slice(t.from, t.to + 1).some((x) => SUMMARY.test(plain(x ?? "")));
  const start = (place: string) => {
    const block: Block = { place: arabicRoomName(place).slice(0, 80), level, walls: [], ceiling: null };
    blocks.push(block);
    open.push(block);
  };
  /** Below the total of a floor: another wall before the money of them all. */
  const goesOn = (rest: string[][]) => {
    for (const r of rest) {
      const word = cell(r, "place", 120) ?? cell(r, "label", 300);
      if (!word || summed(r)) continue;
      if (MONEY.test(plain(word))) return false;
      if (sizeCols.every((c) => some(figure(r[c])))) return true;
    }
    return false;
  };
  const body = rows.slice(t.body, t.end);
  let rest: string[][] = [];
  for (const [i, r] of body.entries()) {
    const inside = r.slice(t.from, t.to + 1);
    const [place, label] = [cell(r, "place", 120), cell(r, "label", 300)];
    const [net, ceiling] = [read(r, "net"), read(r, "ceiling")];
    const sizes = sizeCols.map((c) => figure(r[c]));
    const figures = inside.some((x, i) => i + t.from !== number && figure(x) !== null);
    // figures without a word that are not a wall's: the total of what stands above them
    const wordless = !place && !label && figures && (some(net) || !sizes.every(some));
    if (wordless || summed(r)) {
      if (open.length) totals.push({ of: open, net, ceiling });
      // the total of a floor, or of all of them
      else if (!goesOn(body.slice(i + 1))) {
        rest = body.slice(i + 1);
        break;
      }
      open = [];
      continue;
    }
    const text = place ?? label;
    if (text && /سعر|مستحق|مصنعي|تكلف/.test(plain(text))) continue; // the contractor's account under the measured walls
    if (!figures) {
      if (text && levelOf(text)) level = levelOf(text);
      else if (text) start(text);
      continue;
    }
    if (place) start(place);
    const block = open.at(-1);
    if (!block) continue;
    const [count, gross, deducted] = [read(r, "count"), read(r, "gross"), read(r, "deducted")];
    const value = [...sizes, count].filter(some).reduce((a, x) => a.times(x), D("1"));
    const isCeiling = at(t.heads, "ceiling") !== undefined && /^(ال)?سقف( |$)/.test(plain(label ?? ""));
    const above = some(ceiling) ? ceiling : isCeiling && sizes.some(some) ? value.abs() : null;
    if (above) block.ceiling = above.plus(block.ceiling ?? ZERO);
    if (isCeiling) continue;
    if (!sizes.some(some)) continue;
    if (some(gross) && some(deducted)) continue; // written on both sides: the file counts it as nothing
    if (count?.isZero() && !some(gross) && !some(deducted)) continue; // none of them
    const minus = inside.some((x, i) => !used.has(i + t.from) && /^\s*[-−]\s*$/.test(x ?? ""));
    const deduct =
      some(deducted) || value.isNegative() || (!some(gross) && (minus || TAKEN_AWAY.test(plain(label ?? ""))));
    const [length, width] = sizes.map((x) => x?.abs() ?? null);
    const row = rowOf({
      label,
      deduct,
      count: some(count) ? str(count) : null,
      length: str(length),
      width: str(width),
    });
    block.walls.push({ ...row, value: value.abs(), sizes: sizes.map((x) => x?.abs() ?? null) });
  }
  // the total of the walls stands in the column of the ceilings
  const crossed = totals.filter((x) => x.net === null && x.ceiling && near(x.ceiling, wallsOf(x.of)));
  const isCrossed = crossed.length * 2 > totals.length;
  const printed: { what: string; file: Decimal | null; ours: Decimal }[] = [];
  for (const { of, ...x } of totals) {
    const [net, ceiling] = isCrossed ? [x.ceiling, null] : [x.net, x.ceiling];
    const what = of[0]!.place;
    printed.push({ what, file: net, ours: wallsOf(of) });
    if (!some(ceiling)) continue;
    const own = of.filter((b) => b.ceiling);
    // the ceiling stands on the room's total only; written on the rows too, the total is one more sum to check
    if (own.length) printed.push({ what: `${what} — أسقف`, file: ceiling, ours: sum(own.map((b) => b.ceiling!)) });
    else of.at(-1)!.ceiling = ceiling;
  }
  return { blocks: blocks.filter((b) => b.walls.length || b.ceiling), printed, rest };
}

const openingKind = (label: string | null): OpeningKind => {
  const t = (label ?? "").toLowerCase();
  if (/شباك|شبابيك|نافذ|window|(^|\s)ش\s*\d/.test(t)) return "WINDOW";
  return /باب|ابواب|أبواب|جرار|door/.test(t) ? "DOOR" : "OPENING";
};

/** One long wall (the way around the room) with its height, and little beside it: a room. */
export function roomOf(b: Block): FileRoom | null {
  const added = b.walls.filter((w) => !w.deduct);
  const main = added.reduce<Wall | null>((a, w) => (!a || w.value.gt(a.value) ? w : a), null);
  if (!main || !b.ceiling || main.sizes.length !== 2 || !main.sizes.every(some)) return null;
  const others = sum(added.filter((w) => w !== main).map((w) => w.value));
  if (others.times(2).gt(main.value)) return null;
  const [around, height] = main.sizes as [Decimal, Decimal];
  const whole = (w: Wall) => D(w.count ?? "1").isInteger() && w.sizes.every(some);
  const holes = b.walls.filter((w) => w.deduct);
  return {
    nameAr: b.place,
    level: b.level,
    kind: kindOfName(b.place),
    length: null,
    width: null,
    height: height.toString(),
    floorArea: text(b.ceiling),
    perimeter: text(around.times(D(main.count ?? "1"))),
    wallExtra: text(others.minus(sum(holes.filter((w) => !whole(w)).map((w) => w.value)))),
    openings: holes.filter(whole).map((w) => ({
      kind: openingKind(w.label),
      count: Math.max(1, Number(w.count ?? "1")),
      width: w.length!,
      height: w.width!,
    })),
  };
}
