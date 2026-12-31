/**
 * Quantity take-off (الحصر): what the rooms of an apartment and its measure sheets come to, and the quantity a line's
 * rule takes from them. Pure and free of the database, so the take-off page shows the same figures while typing that
 * the service stores.
 */
import { D, measuredQty, measureSheetQty, sum, ZERO, type Decimal, type DecimalLike } from "@/lib/money";
import { evalSum } from "@/lib/typed-sum";
import { kindOfName, roomKey } from "./room-words";

export const ROOM_KINDS = [
  "RECEPTION",
  "BEDROOM",
  "BATHROOM",
  "KITCHEN",
  "CORRIDOR",
  "BALCONY",
  "OFFICE",
  "OTHER",
] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

export const MEASURES = [
  "FLOOR_AREA",
  "CEILING_AREA",
  "WALL_AREA",
  "WALLS_AND_CEILING",
  "WALL_TILES",
  "FLOOR_AND_WALL_TILES",
  "PERIMETER",
  "SKIRTING",
  "WATERPROOFING",
  "DOOR_COUNT",
  "DOOR_WIDTH",
  "WINDOW_COUNT",
  "WINDOW_AREA",
  "ROOM_COUNT",
  "LIGHT_POINTS",
  "SOCKET_POINTS",
  "WATER_POINTS",
  "AC_UNITS",
  "UNIT_AREA",
] as const;
export type Measure = (typeof MEASURES)[number];
/** A line may also take the total of a measure sheet of its version; an item of the catalog can't name one. */
export const LINE_MEASURES = [...MEASURES, "SHEET"] as const;
export type LineMeasure = (typeof LINE_MEASURES)[number];

/** OPENING = a gap with neither a door nor a window: taken from the walls and the skirting, counted as nothing. */
export const OPENING_KINDS = ["DOOR", "WINDOW", "OPENING"] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];
export interface OpeningSize {
  kind: OpeningKind;
  count: number;
  width: DecimalLike;
  height: DecimalLike;
}

export interface RoomSize {
  /** A rule may ask for rooms by name. */
  nameAr?: string;
  kind: RoomKind;
  /** How many rooms like it are on its floor. */
  count: number;
  /** How many floors are like its floor (الدور المتكرر). */
  floors: number;
  length: DecimalLike | null;
  width: DecimalLike | null;
  height: DecimalLike | null;
  /** How high the walls are tiled; null = up to the ceiling. */
  tileHeight: DecimalLike | null;
  /** Read from the drawing: they replace length × width and 2 × (length + width). */
  floorArea: DecimalLike | null;
  perimeter: DecimalLike | null;
  ceilingDrop: DecimalLike;
  doorCount: number;
  doorWidth: DecimalLike;
  doorHeight: DecimalLike;
  windowCount: number;
  windowWidth: DecimalLike;
  windowHeight: DecimalLike;
  lightPoints: number;
  socketPoints: number;
  waterPoints: number;
  acUnits: number;
  /** How high its insulation climbs; null = the version's own height. */
  waterproofHeight: DecimalLike | null;
  /** m² of plastered walls added (a parapet, reveals) or taken away. */
  wallExtra: DecimalLike;
  /** Doors, windows and open gaps of other sizes than the usual ones above. */
  openings: OpeningSize[];
}

export interface Rule {
  measure: LineMeasure;
  /** The measure sheet, with SHEET. */
  sheet?: string | null;
  /** Rooms of these kinds and the ones called by these names; neither = every room. */
  rooms: RoomKind[];
  names?: string[];
  factor: DecimalLike;
  extra: DecimalLike;
}
/** The rooms a rule measures. */
export function roomsOf<R extends Pick<RoomSize, "kind" | "nameAr">>(rule: Pick<Rule, "rooms" | "names">, rooms: R[]) {
  const names = new Set((rule.names ?? []).map(roomKey));
  if (!rule.rooms.length && !names.size) return rooms;
  return rooms.filter((r) => rule.rooms.includes(r.kind) || (names.size > 0 && names.has(roomKey(r.nameAr ?? ""))));
}

type Measured = Record<Exclude<Measure, "UNIT_AREA">, Decimal>;

const floor0 = (x: Decimal) => (x.isNegative() ? ZERO : x);
const int = (n: number) => D(String(n));

/** One room row (× its count, × the floors like its own), exact: only the line's quantity is rounded. */
export function measureRoom(r: RoomSize, upstand: DecimalLike): Measured {
  const n = int(r.count).times(int(r.floors));
  const sides = r.length !== null && r.width !== null;
  const area = r.floorArea !== null ? D(r.floorArea) : sides ? D(r.length!).times(D(r.width!)) : ZERO;
  const perimeter = r.perimeter !== null ? D(r.perimeter) : sides ? D(r.length!).plus(D(r.width!)).times(2) : ZERO;
  const usual: OpeningSize[] = [
    { kind: "DOOR", count: r.doorCount, width: r.doorWidth, height: r.doorHeight },
    { kind: "WINDOW", count: r.windowCount, width: r.windowWidth, height: r.windowHeight },
  ];
  const openings = [...usual, ...r.openings];
  const of = (kinds: OpeningKind[], value: (o: OpeningSize) => Decimal) =>
    sum(openings.filter((o) => kinds.includes(o.kind)).map((o) => value(o).times(int(o.count))));
  const areaOf = (o: OpeningSize) => D(o.width).times(D(o.height));
  const wide = (o: OpeningSize) => D(o.width);
  const windowsArea = of(["WINDOW"], areaOf);
  const walls =
    r.height !== null
      ? floor0(
          perimeter
            .times(D(r.height))
            .minus(of([...OPENING_KINDS], areaOf))
            .plus(D(r.wallExtra)),
        )
      : ZERO;
  const ceiling = area.plus(D(r.ceilingDrop));
  // tiles that stop below the ceiling meet only the lower part of a door
  const tiled = r.tileHeight ?? r.height;
  const doorsTiled = (to: Decimal) =>
    of(["DOOR", "OPENING"], (o) => D(o.width).times(D(o.height).gt(to) ? to : D(o.height)));
  const tiles =
    tiled !== null
      ? floor0(
          perimeter
            .times(D(tiled))
            .minus(doorsTiled(D(tiled)))
            .minus(windowsArea),
        )
      : ZERO;
  const one: Measured = {
    FLOOR_AREA: area,
    CEILING_AREA: ceiling,
    WALL_AREA: walls,
    WALLS_AND_CEILING: walls.plus(ceiling),
    WALL_TILES: tiles,
    FLOOR_AND_WALL_TILES: area.plus(tiles),
    PERIMETER: perimeter,
    SKIRTING: floor0(perimeter.minus(of(["DOOR", "OPENING"], wide))),
    WATERPROOFING: area.plus(perimeter.times(D(r.waterproofHeight ?? upstand))),
    DOOR_COUNT: of(["DOOR"], () => D("1")),
    DOOR_WIDTH: of(["DOOR"], wide),
    WINDOW_COUNT: of(["WINDOW"], () => D("1")),
    WINDOW_AREA: windowsArea,
    ROOM_COUNT: D("1"),
    LIGHT_POINTS: int(r.lightPoints),
    SOCKET_POINTS: int(r.socketPoints),
    WATER_POINTS: int(r.waterPoints),
    AC_UNITS: int(r.acUnits),
  };
  return Object.fromEntries(Object.entries(one).map(([k, v]) => [k, v.times(n)])) as Measured;
}

export type RoomGap = "size" | "height" | "doors" | "windows";
/** What is still missing from a room for its areas to be right (shown next to it). */
export function roomGaps(r: RoomSize): RoomGap[] {
  const sized = (r.length !== null && r.width !== null) || (r.floorArea !== null && r.perimeter !== null);
  const flat = (width: DecimalLike, height: DecimalLike) => D(width).isZero() || D(height).isZero();
  const gaps: Record<RoomGap, boolean> = {
    size: !sized,
    height: r.height === null,
    doors: r.doorCount > 0 && flat(r.doorWidth, r.doorHeight),
    windows: r.windowCount > 0 && flat(r.windowWidth, r.windowHeight),
  };
  return (Object.keys(gaps) as RoomGap[]).filter((g) => gaps[g]);
}

// ───────────── measure sheets (كشوف الحصر) ─────────────

export const SIZES = ["length", "width", "height"] as const;
export type Size = (typeof SIZES)[number];
export interface SheetRow extends Record<Size, DecimalLike | null> {
  /** Taken away: an opening in a measured wall. */
  deduct: boolean;
  count: DecimalLike | null;
}

const UNIT_SIZES: Record<string, readonly Size[]> = { m2: ["length", "width"], lm: ["length"], m3: SIZES };
/** The units of what is measured on a drawing, not counted or agreed as a whole. */
export const MEASURED_UNITS = Object.keys(UNIT_SIZES);
/** The sizes that make a quantity in this unit; a unit that is counted or weighed has none. */
export const sizesOf = (unitCode: string): readonly Size[] => UNIT_SIZES[unitCode] ?? [];

/** Number × sizes, as much of it as is filled: an area written as one figure stands for itself. */
export function rowQty(r: SheetRow, unitCode: string): Decimal {
  const filled = [r.count, ...sizesOf(unitCode).map((f) => r[f])].filter((x) => x !== null);
  return filled.length ? filled.reduce<Decimal>((a, x) => a.times(D(x)), D("1")) : ZERO;
}

export const sheetQty = (rows: SheetRow[], unitCode: string): Decimal =>
  measureSheetQty(rows.map((r) => (r.deduct ? rowQty(r, unitCode).neg() : rowQty(r, unitCode))));

export function takeoffQty(
  rule: Rule,
  rooms: RoomSize[],
  at: { upstand: DecimalLike; unitArea: DecimalLike | null; sheets?: Map<string, Decimal> },
): Decimal {
  const m = rule.measure;
  if (m === "SHEET") return measuredQty(at.sheets?.get(rule.sheet ?? "") ?? ZERO, rule.factor, rule.extra);
  const measured =
    m === "UNIT_AREA" ? D(at.unitArea ?? ZERO) : sum(roomsOf(rule, rooms).map((r) => measureRoom(r, at.upstand)[m]));
  return measuredQty(measured, rule.factor, rule.extra);
}

// ───────────── pasting a room list from Excel ─────────────

const NUMBER = /^\d+(\.\d+)?$/;

/**
 * Cells copied from a sheet, row by row, without the serial number that stands before the words of a row ("1 | مطبخ |
 * 4 | 3"). Null when the text is one cell, not a table.
 */
export function pastedTable(text: string, isNumber: (cell: string) => boolean): string[][] | null {
  const rows = text
    .replace(/\r/g, "")
    .replace(/\n+$/, "")
    .split("\n")
    .map((r) => r.split("\t").map((c) => c.trim()));
  if (rows.length === 1 && rows[0]!.length < 2) return null;
  return rows.map((cells) => {
    const [no, word] = cells.flatMap((c, i) => (c ? [i] : []));
    if (no === undefined || word === undefined || !/^\p{N}+$/u.test(cells[no]!) || isNumber(cells[word]!)) return cells;
    return cells.slice(word + 1).some((c) => c && isNumber(c)) ? cells.slice(word) : cells;
  });
}

/**
 * Rows copied from a sheet: name, length, width, height, doors, windows (the last ones may be missing). The kind is
 * read from the name. Null when the text is not a table.
 */
export function parseRoomRows(text: string, toNumber: (s: string) => string) {
  const num = (s: string | undefined) => {
    const v = toNumber(s ?? "");
    return NUMBER.test(v) ? v : evalSum(s ?? "");
  };
  const isNumber = (c: string) => num(c) !== null;
  const rows = pastedTable(text, isNumber);
  if (!rows) return null;
  // words over words: the headings came along
  const isHeading = (r: string[]) => r.slice(1).some(Boolean) && !r.slice(1).some((c) => c && isNumber(c));
  return rows
    .filter((r, i) => r[0] && !(i === 0 && rows.length > 1 && isHeading(r)))
    .map((r) => ({
      nameAr: r[0]!.trim().slice(0, 80),
      kind: kindOfName(r[0]!),
      length: num(r[1]),
      width: num(r[2]),
      height: num(r[3]),
      doorCount: Math.trunc(Number(num(r[4]) ?? "0")),
      windowCount: Math.trunc(Number(num(r[5]) ?? "0")),
    }));
}
