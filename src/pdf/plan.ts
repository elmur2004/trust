import { round2, sum, type Decimal } from "@/lib/money";
import { measureRoom } from "@/modules/estimates/takeoff";

/**
 * Turns the measured rooms of an apartment into a floor plan to draw: every room a rectangle as large as its share of
 * the floor, walls shared, doors and windows where a plan would have them. It shows how the space is divided, not
 * where the rooms really are: the drawing says so. Pure geometry, in the units of the box it is given.
 */
export interface PlanRoom {
  name: string;
  kind: string;
  /** m² of one such room. */
  area: number;
}
/** A floor of the apartment or villa. */
export interface PlanLevel {
  name: string | null;
  /** How many floors look like this one. */
  times: number;
  /** m² of one of them. */
  total: string;
  rooms: PlanRoom[];
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Side = "top" | "bottom" | "left" | "right";
export interface Opening {
  side: Side;
  /** From the start of that side (left or top) to the opening, and how long it is. */
  at: number;
  size: number;
}
export interface PlacedRoom extends PlanRoom, Rect {
  door: (Opening & { hinge: "start" | "end" }) | null;
  window: Opening | null;
  /** Runs along the edge of the building, outside its walls. */
  outside: boolean;
}

const EPS = 0.01;

/** Squarified treemap: rectangles of the given areas that fill the box, each as close to a square as they can be. */
export function squarify(areas: number[], box: Rect): Rect[] {
  const total = areas.reduce((a, b) => a + b, 0);
  if (!areas.length || total <= 0) return [];
  const scale = (box.w * box.h) / total;
  const out: Rect[] = [];
  let free = { ...box };
  let row: number[] = [];
  const worst = (r: number[], side: number) => {
    const s = r.reduce((a, b) => a + b, 0);
    return Math.max(...r.map((a) => Math.max((side * side * a) / (s * s), (s * s) / (side * side * a))));
  };
  const place = () => {
    const s = row.reduce((a, b) => a + b, 0);
    const wide = free.w >= free.h;
    const depth = s / (wide ? free.h : free.w);
    let at = wide ? free.y : free.x;
    for (const a of row) {
      const along = a / depth;
      out.push(wide ? { x: free.x, y: at, w: depth, h: along } : { x: at, y: free.y, w: along, h: depth });
      at += along;
    }
    free = wide
      ? { x: free.x + depth, y: free.y, w: free.w - depth, h: free.h }
      : { x: free.x, y: free.y + depth, w: free.w, h: free.h - depth };
    row = [];
  };
  for (const a of areas.map((x) => x * scale)) {
    const side = Math.min(free.w, free.h);
    if (row.length && worst([...row, a], side) > worst(row, side)) place();
    row.push(a);
  }
  if (row.length) place();
  return out;
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);

/** The wall two rooms share, seen from the first: its side, and where it starts and ends in the box. */
function shared(a: Rect, b: Rect): { side: Side; from: number; to: number } | null {
  const v = overlap(a.y, a.y + a.h, b.y, b.y + b.h);
  const h = overlap(a.x, a.x + a.w, b.x, b.x + b.w);
  const y = { from: Math.max(a.y, b.y), to: Math.min(a.y + a.h, b.y + b.h) };
  const x = { from: Math.max(a.x, b.x), to: Math.min(a.x + a.w, b.x + b.w) };
  if (v > EPS && Math.abs(a.x + a.w - b.x) < EPS) return { side: "right", ...y };
  if (v > EPS && Math.abs(b.x + b.w - a.x) < EPS) return { side: "left", ...y };
  if (h > EPS && Math.abs(a.y + a.h - b.y) < EPS) return { side: "bottom", ...x };
  if (h > EPS && Math.abs(b.y + b.h - a.y) < EPS) return { side: "top", ...x };
  return null;
}

/** Rooms people walk through: the others open on them. */
const HUB: Record<string, number> = { CORRIDOR: 3, RECEPTION: 2, OTHER: 0 };

export function planOf(rooms: PlanRoom[], box: { w: number; h: number }, door = 9): PlacedRoom[] {
  const known = rooms.filter((r) => r.area > 0);
  const sum = (rs: PlanRoom[]) => rs.reduce((a, r) => a + r.area, 0);
  const byArea = (a: PlanRoom, b: PlanRoom) => b.area - a.area || (a.name < b.name ? -1 : 1);
  const inside = known.filter((r) => r.kind !== "BALCONY").sort(byArea);
  const balconies = known.filter((r) => r.kind === "BALCONY").sort(byArea);
  if (!inside.length) return [];
  const strip = balconies.length ? Math.min(0.22, Math.max(0.12, sum(balconies) / sum(known))) * box.h : 0;
  const house = { x: 0, y: 0, w: box.w, h: box.h - strip };
  const placed: PlacedRoom[] = squarify(
    inside.map((r) => r.area),
    house,
  ).map((rect, i) => ({ ...inside[i]!, ...rect, door: null, window: null, outside: false }));
  let x = 0;
  for (const b of balconies) {
    const w = (b.area / sum(balconies)) * box.w;
    placed.push({ ...b, x, y: house.h, w, h: strip, door: null, window: null, outside: true });
    x += w;
  }
  for (const r of placed) {
    const ways = placed
      .filter((o) => o !== r && !o.outside)
      .flatMap((o) => {
        const s = shared(r, o);
        return s && s.to - s.from > door * 1.5
          ? [{ ...s, rank: (HUB[o.kind] ?? 0) * 100 + (o.area > r.area ? 1 : 0) }]
          : [];
      })
      .sort((a, b) => b.rank - a.rank || b.to - b.from - (a.to - a.from));
    const best = ways[0];
    // the largest room is the way in: its own door would open on nothing
    if (best && r !== placed[0]) {
      const upright = best.side === "top" || best.side === "bottom";
      const start = upright ? r.x : r.y;
      // a door that opens into the room is never longer than the room is deep
      const size = r.outside
        ? Math.min(door * 1.9, (best.to - best.from) * 0.7)
        : Math.min(door, (upright ? r.h : r.w) * 0.8);
      const gap = r.outside ? (best.to - best.from - size) / 2 : Math.min(door * 0.45, best.to - best.from - size);
      r.door = { side: best.side, at: best.from - start + gap, size, hinge: "start" };
    }
    if (r.outside) continue;
    const free: { side: Side; length: number }[] = [
      ...(r.x < EPS ? [{ side: "left" as const, length: r.h }] : []),
      ...(r.x + r.w > box.w - EPS ? [{ side: "right" as const, length: r.h }] : []),
      ...(r.y < EPS ? [{ side: "top" as const, length: r.w }] : []),
      ...(!strip && r.y + r.h > house.h - EPS ? [{ side: "bottom" as const, length: r.w }] : []),
    ];
    const wall = free.filter((f) => f.length > door * 1.6).sort((a, b) => b.length - a.length)[0];
    if (wall) {
      const size = Math.min(wall.length * (r.kind === "BATHROOM" ? 0.3 : 0.46), door * 3);
      r.window = { side: wall.side, at: (wall.length - size) / 2, size };
    }
  }
  return placed;
}

/** How wide letters are inside a word of the headline font, whose size is 1; the rest are ordinary. */
const LETTERS: [RegExp, number][] = [
  [/[اأإآلرز1 .·²]/, 0.32],
  [/[يىئبتثن]/, 0.5],
  [/[سشصض]/, 1.04],
];
/** About how wide a text is, never much less than it is: enough to keep its place clear on a drawing. */
export const textWidth = (s: string) =>
  [...s].reduce((w, c) => w + (LETTERS.find(([these]) => these.test(c))?.[1] ?? 0.66), 0);

/** The name on one line, or on the two that break it most evenly; cut only where even they are wider than the place. */
function nameLines(name: string, place: number, two: boolean): { names: string[]; whole: boolean } {
  const words = name.trim().split(/\s+/);
  const widest = (lines: string[]) => Math.max(...lines.map(textWidth));
  const halves = words
    .slice(1)
    .map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")])
    .sort((a, b) => widest(a) - widest(b));
  const lines = widest([words.join(" ")]) > place && two && halves[0] ? halves[0] : [words.join(" ")];
  const cut = (s: string) => {
    if (textWidth(s) <= place) return s;
    let n = s.length - 1;
    while (n > 1 && textWidth(`${s.slice(0, n)}.`) > place) n--;
    return `${s.slice(0, n).trimEnd()}…`;
  };
  return { names: lines.map(cut), whole: widest(lines) <= place };
}

/** The name and the area in a box of these mm: smaller letters before a cut name, none that paper does not show. */
function labelIn(name: string, w: number, h: number) {
  if (h < 5) return null;
  const best = Math.min(4.1, Math.max(2.5, Math.min(w / 7, h / 3.6)));
  const at = (size: number) => ({
    size,
    area: h > size * 3.4,
    ...nameLines(name, (w - 1.8) / size, h > size * 4.7),
  });
  const label = at(best);
  const small = label.whole ? label : at(2.2);
  // three letters and dots say nothing
  return small.whole || w >= 11 ? small : null;
}

export interface RoomLabel {
  /** The middle of what is written. */
  x: number;
  y: number;
  size: number;
  names: string[];
  /** There is room for its area under the name. */
  area: boolean;
  /** Written along the room: its name has no place across it. */
  turned: boolean;
}

/** What is written in a room, how large and where: in its middle, or as far beside its door's swing as the room lets it. */
export function roomLabel(r: PlacedRoom): RoomLabel | null {
  const across = labelIn(r.name, r.w, r.h);
  const along = !across?.whole && r.h > r.w ? labelIn(r.name, r.h, r.w) : null;
  const turned = !!along?.whole;
  const l = turned ? along : across;
  if (!l) return null;
  const long = Math.max(...l.names.map(textWidth)) * l.size;
  const tall = l.names.length * l.size * 1.2 + (l.area ? l.size * 1.15 : 0);
  const [w, h] = turned ? [tall, long] : [long, tall];
  let x = r.x + r.w / 2;
  let y = r.y + r.h / 2;
  if (r.door && !r.outside) {
    const { side, at, size } = r.door;
    const upright = side === "top" || side === "bottom";
    const [room, text, wall, over] = upright ? [r.h, h, r.w, w] : [r.w, w, r.h, h];
    if (at < (wall + over) / 2 && at + size > (wall - over) / 2) {
      const free = (room - text) / 2;
      const by = Math.max(0, Math.min(size - free, free - 1.8));
      if (upright) y += side === "top" ? by : -by;
      else x += side === "left" ? by : -by;
    }
  }
  return { x, y, size: l.size, names: l.names, area: l.area, turned };
}

type MeasuredRoom = Parameters<typeof measureRoom>[0] & { nameAr: string; level: string | null };

/** More rooms than this on one floor are a building, not a plan somebody reads. */
const MAX_DRAWN = 40;

/** How often a typical floor is built, as Arabic counts it. */
export const floorsText = (n: number) => (n === 2 ? "دورين" : `${n} ${n <= 10 ? "أدوار" : "دور"}`);

/**
 * The rooms with a measured floor, floor by floor in the order they were entered. Identical rooms are drawn one by one,
 * a floor that repeats once.
 */
export function planLevels(rooms: MeasuredRoom[]): PlanLevel[] {
  const levels = new Map<string, { of: MeasuredRoom; area: Decimal }[]>();
  for (const of of rooms) {
    const area = measureRoom({ ...of, count: 1, floors: 1 }, "0").FLOOR_AREA;
    if (!area.isZero()) levels.set(of.level ?? "", [...(levels.get(of.level ?? "") ?? []), { of, area }]);
  }
  return [...levels].flatMap(([name, measured]) => {
    const drawn = measured.flatMap(({ of, area }) =>
      Array.from({ length: of.count }, (_, i) => ({
        name: of.count > 1 ? `${of.nameAr} ${i + 1}` : of.nameAr,
        kind: of.kind,
        area: area.toNumber(),
      })),
    );
    if (drawn.length > MAX_DRAWN) return [];
    const total = round2(sum(measured.map(({ of, area }) => area.times(of.count)))).toString();
    return [{ name: name || null, times: measured[0]!.of.floors, total, rooms: drawn }];
  });
}
