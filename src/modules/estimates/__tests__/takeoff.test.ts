/** Take-off: what a room and a sheet measure, and what a rule takes from them. */
import { describe, expect, it } from "vitest";
import { normalizeNumberInput } from "@/lib/digits";
import {
  parseRoomRows,
  roomGaps,
  sheetQty,
  takeoffQty,
  type Measure,
  type RoomSize,
  type Rule,
  type SheetRow,
} from "../takeoff";

const room = (r: Partial<RoomSize>): RoomSize => ({
  kind: "BEDROOM",
  count: 1,
  floors: 1,
  length: null,
  width: null,
  height: null,
  tileHeight: null,
  floorArea: null,
  perimeter: null,
  ceilingDrop: "0",
  doorCount: 0,
  doorWidth: "0.9",
  doorHeight: "2.2",
  windowCount: 0,
  windowWidth: "0",
  windowHeight: "0",
  lightPoints: 0,
  socketPoints: 0,
  waterPoints: 0,
  acUnits: 0,
  waterproofHeight: null,
  wallExtra: "0",
  openings: [],
  ...r,
});
const at = { upstand: "0.3", unitArea: "150" };
const qty = (measure: Measure, rooms: RoomSize[], rule: Partial<Rule> = {}, where = at) =>
  takeoffQty({ measure, rooms: [], factor: "1", extra: "0", ...rule }, rooms, where).toString();

const bedroom = room({
  length: "4",
  width: "5",
  height: "3",
  doorCount: 1,
  doorHeight: "2.1",
  windowCount: 1,
  windowWidth: "1.2",
  windowHeight: "1.4",
  socketPoints: 6,
  lightPoints: 2,
  acUnits: 1,
});

describe("measures of one room (4 × 5 × 3, a 0.9 × 2.1 door and a 1.2 × 1.4 window)", () => {
  it.each<[Measure, string]>([
    ["FLOOR_AREA", "20"],
    ["CEILING_AREA", "20"],
    ["PERIMETER", "18"],
    // 18 × 3 − 1.89 − 1.68
    ["WALL_AREA", "50.43"],
    ["WALLS_AND_CEILING", "70.43"],
    // the skirting stops at the door
    ["SKIRTING", "17.1"],
    ["WATERPROOFING", "25.4"],
    ["DOOR_COUNT", "1"],
    ["DOOR_WIDTH", "0.9"],
    ["WINDOW_COUNT", "1"],
    ["WINDOW_AREA", "1.68"],
    ["ROOM_COUNT", "1"],
    ["LIGHT_POINTS", "2"],
    ["SOCKET_POINTS", "6"],
    ["WATER_POINTS", "0"],
    ["AC_UNITS", "1"],
    ["UNIT_AREA", "150"],
  ])("%s = %s", (m, expected) => expect(qty(m, [bedroom])).toBe(expected));
});

describe("what changes a room's figures", () => {
  it("a floor that repeats is measured with all its rooms", () => {
    const floor = [
      room({ length: "4", width: "3", count: 2, floors: 4 }),
      room({ kind: "BATHROOM", length: "2", width: "1.5", floors: 4 }),
    ];
    expect(qty("FLOOR_AREA", floor)).toBe("108"); // 4 × (2 × 12 + 3)
    expect(qty("ROOM_COUNT", floor)).toBe("12");
  });
  it("counts identical rooms", () => {
    const baths = [room({ kind: "BATHROOM", count: 2, length: "2", width: "2.5" })];
    expect(qty("WATERPROOFING", baths)).toBe("15.4");
    expect(qty("WATERPROOFING", baths, {}, { ...at, upstand: "0.2" })).toBe("13.6");
    expect(qty("ROOM_COUNT", baths)).toBe("2");
  });

  it("area and perimeter read from the drawing replace the sides", () => {
    const l = room({ length: "9", width: "9", height: "2.8", floorArea: "31.5", perimeter: "24.2" });
    expect(qty("FLOOR_AREA", [l])).toBe("31.5");
    expect(qty("WALL_AREA", [l])).toBe("67.76");
  });

  it("vertical gypsum drops are part of the ceiling, not of the floor", () => {
    const r = room({ length: "5", width: "6", ceilingDrop: "6" });
    expect(qty("CEILING_AREA", [r])).toBe("36");
    expect(qty("FLOOR_AREA", [r])).toBe("30");
  });

  it("tiles that stop below the ceiling: the door is deducted up to their height only", () => {
    const b = room({ kind: "BATHROOM", length: "2", width: "2", height: "2.8", doorCount: 1, tileHeight: "1.2" });
    // 8 × 1.2 − 0.9 × 1.2
    expect(qty("WALL_TILES", [b])).toBe("8.52");
    expect(qty("FLOOR_AND_WALL_TILES", [b])).toBe("12.52");
    // up to the ceiling when no height was given: 8 × 2.8 − 0.9 × 2.2
    expect(qty("WALL_TILES", [{ ...b, tileHeight: null }])).toBe("20.42");
  });

  it("never goes below zero, and says what a room is missing", () => {
    const tiny = room({ length: "1", width: "1", height: "1", doorCount: 3 });
    expect(qty("WALL_AREA", [tiny])).toBe("0");
    expect(qty("SKIRTING", [room({ length: "0.5", width: "0.5", doorCount: 3 })])).toBe("0");
    expect(roomGaps(room({ length: "3" }))).toEqual(["size", "height"]);
    expect(roomGaps(room({ floorArea: "3", perimeter: "7", height: "3" }))).toEqual([]);
    const sized = { length: "4", width: "3", height: "3" };
    // two windows of no size take nothing from the walls
    expect(roomGaps(room({ ...sized, windowCount: 2 }))).toEqual(["windows"]);
    expect(roomGaps(room({ ...sized, windowCount: 2, windowWidth: "1.2", windowHeight: "1.4" }))).toEqual([]);
    expect(roomGaps(room({ ...sized, doorCount: 1, doorHeight: "0" }))).toEqual(["doors"]);
  });
});

describe("a room with more than its usual door and window", () => {
  // 5 × 4 × 3, one door 0.9 × 2.2 and one window 1.2 × 1.2 as usual, and three openings of their own sizes
  const living = room({
    kind: "RECEPTION",
    length: "5",
    width: "4",
    height: "3",
    doorCount: 1,
    windowCount: 1,
    windowWidth: "1.2",
    windowHeight: "1.2",
    openings: [
      { kind: "DOOR", count: 2, width: "1.5", height: "2.4" },
      { kind: "WINDOW", count: 1, width: "2", height: "1.5" },
      { kind: "WINDOW", count: 2, width: "0.6", height: "0.6" },
    ],
  });
  it.each<[Measure, string]>([
    // 54 − 1.98 − 1.44 − 7.2 − 3 − 0.72
    ["WALL_AREA", "39.66"],
    // 18 − 0.9 − 3
    ["SKIRTING", "14.1"],
    ["DOOR_COUNT", "3"],
    ["DOOR_WIDTH", "3.9"],
    ["WINDOW_COUNT", "4"],
    // 1.44 + 3 + 0.72
    ["WINDOW_AREA", "5.16"],
    ["WALL_TILES", "39.66"],
  ])("%s = %s", (m, expected) => expect(qty(m, [living])).toBe(expected));

  it("tiles deduct each door up to their own height only", () => {
    // 18 × 1.2 − 0.9 × 1.2 − 3 × 1.2 − 5.16
    expect(qty("WALL_TILES", [{ ...living, tileHeight: "1.2" }])).toBe("11.76");
  });

  it("walls added by hand (a parapet) or taken away count for plaster and paint, not for tiles", () => {
    const roof = room({ length: "5", width: "4", height: "3", wallExtra: "6.5" });
    expect(qty("WALL_AREA", [roof])).toBe("60.5");
    expect(qty("WALLS_AND_CEILING", [roof])).toBe("80.5");
    expect(qty("WALL_TILES", [roof])).toBe("54");
    expect(qty("WALL_AREA", [{ ...roof, wallExtra: "-4" }])).toBe("50");
    expect(qty("WALL_AREA", [{ ...roof, wallExtra: "-400" }])).toBe("0");
  });

  it("insulation climbs as high as the room says, or as the estimate does", () => {
    const wet = room({ length: "2", width: "2" });
    expect(qty("WATERPROOFING", [wet, { ...wet, waterproofHeight: "0.15" }, { ...wet, waterproofHeight: "0" }])).toBe(
      "15.6",
    );
  });
});

describe("a measure sheet", () => {
  const row = (r: Partial<SheetRow>): SheetRow => ({
    deduct: false,
    count: null,
    length: null,
    width: null,
    height: null,
    ...r,
  });
  const total = (unit: string, ...rows: Partial<SheetRow>[]) => sheetQty(rows.map(row), unit).toString();

  it("multiplies what is filled, takes openings away, and rounds once at the end", () => {
    // 3.6 × 2.8 × 2 − 0.9 × 2.2
    expect(
      total("m2", { count: "2", length: "3.6", width: "2.8" }, { deduct: true, length: "0.9", width: "2.2" }),
    ).toBe("18.18");
    // an area written as one figure
    expect(total("m2", { length: "145" })).toBe("145");
    // 3 × 0.3335 = 1.0005, not 3 × 0.334
    expect(total("m2", ...Array.from({ length: 3 }, () => ({ length: "0.667", width: "0.5" })))).toBe("1.001");
  });
  it("the unit says which sizes count", () => {
    const wall = { count: "2", length: "4", width: "3", height: "0.25" };
    expect(total("m2", wall)).toBe("24");
    expect(total("lm", wall)).toBe("8");
    expect(total("m3", wall)).toBe("6");
    expect(total("pcs", wall)).toBe("2");
    expect(total("ton", { count: "1.275" })).toBe("1.275");
  });
  it("never goes below zero, and an empty sheet is zero", () => {
    expect(total("m2", { deduct: true, length: "2", width: "2" })).toBe("0");
    expect(total("m2")).toBe("0");
  });
  it("a line takes the sheet it names, times its factor plus its extra", () => {
    const sheets = new Map([
      ["walls", sheetQty([row({ length: "10", width: "3" })], "m2")],
      ["fence", sheetQty([row({ length: "7" })], "lm")],
    ]);
    const line = (sheet: string | null, rule: Partial<Rule> = {}) =>
      takeoffQty({ measure: "SHEET", sheet, rooms: [], factor: "1", extra: "0", ...rule }, [], {
        ...at,
        sheets,
      }).toString();
    expect(line("walls", { factor: "1.05", extra: "0.5" })).toBe("32");
    expect(line("fence", { factor: "4" })).toBe("28");
    expect(line("gone")).toBe("0");
  });
});

describe("an open gap (neither a door nor a window)", () => {
  it("is taken from the walls, the skirting and the tiles, and counted as nothing", () => {
    const r = room({
      perimeter: "20",
      height: "3",
      openings: [{ kind: "OPENING", count: 1, width: "3", height: "2.5" }],
    });
    expect(qty("WALL_AREA", [r])).toBe("52.5");
    expect(qty("SKIRTING", [r])).toBe("17");
    expect(qty("WALL_TILES", [{ ...r, tileHeight: "2" }])).toBe("34");
    for (const m of ["DOOR_COUNT", "DOOR_WIDTH", "WINDOW_COUNT", "WINDOW_AREA"] as const) expect(qty(m, [r])).toBe("0");
  });
});

describe("a line's rule", () => {
  const rooms = [
    room({ kind: "RECEPTION", length: "6", width: "7", height: "2.8", doorCount: 4 }),
    bedroom,
    room({ kind: "BATHROOM", length: "2", width: "2", height: "2.8", doorCount: 1 }),
  ];
  it("adds up the kinds it names", () => {
    expect(qty("FLOOR_AREA", rooms, { rooms: ["BEDROOM", "BATHROOM"] })).toBe("24");
    expect(qty("DOOR_COUNT", rooms, { rooms: ["BEDROOM", "BATHROOM", "KITCHEN"] })).toBe("2");
    expect(qty("FLOOR_AREA", rooms, { rooms: ["BALCONY"] })).toBe("0");
  });
  it("adds the rooms it names one by one, however their name is written; a room counts once", () => {
    const flat = [
      room({ nameAr: "الحمام الرئيسي", kind: "BATHROOM", floorArea: "4" }),
      room({ nameAr: "حمام غرفة الماستر", kind: "BATHROOM", floorArea: "3" }),
      room({ nameAr: "غرفة نوم 1", floorArea: "12" }),
      room({ nameAr: "غرفة نوم 2", floorArea: "14" }),
      room({ nameAr: "المطبخ", kind: "KITCHEN", floorArea: "9" }),
    ];
    expect(qty("FLOOR_AREA", flat, { names: ["حمام رئيسى"] })).toBe("4");
    expect(qty("FLOOR_AREA", flat, { names: ["حمام الماستر", "غرفة نوم 2"] })).toBe("17");
    expect(qty("FLOOR_AREA", flat, { rooms: ["BATHROOM"], names: ["الحمام الرئيسي", "مطبخ"] })).toBe("16");
    // the apartment has no such room: nothing is measured, never all of them
    expect(qty("FLOOR_AREA", flat, { names: ["حمام الضيوف"] })).toBe("0");
  });
  it("factor and extra: 20 × 1.05 + 2 = 23; a negative extra stops at zero", () => {
    expect(qty("FLOOR_AREA", [bedroom], { factor: "1.05", extra: "2" })).toBe("23");
    expect(qty("FLOOR_AREA", [bedroom], { extra: "-25" })).toBe("0");
  });
  it("thresholds of 7 doors, 0.90 wide on a 0.22 wall: 1.386 m² (the office's sheet says 1.4)", () => {
    expect(qty("DOOR_WIDTH", [room({ doorCount: 7 })], { factor: "0.22" })).toBe("1.386");
  });
  it("rounds once, at the line: three rooms of a third of a metre are 0.333 m²", () => {
    const third = room({ length: "0.333", width: "0.3335" });
    expect(qty("FLOOR_AREA", [third, third, third])).toBe("0.333");
  });
});

describe("rooms pasted from Excel", () => {
  it("reads name, sides, height, doors and windows, in either digits", () => {
    expect(parseRoomRows("ريسبشن\t٦\t7.5\t2.8\t4\t2\nحمام الضيوف\t1.5\t2\t2.8\t1\n\n", normalizeNumberInput)).toEqual([
      { nameAr: "ريسبشن", kind: "RECEPTION", length: "6", width: "7.5", height: "2.8", doorCount: 4, windowCount: 2 },
      {
        nameAr: "حمام الضيوف",
        kind: "BATHROOM",
        length: "1.5",
        width: "2",
        height: "2.8",
        doorCount: 1,
        windowCount: 0,
      },
    ]);
  });
  it("a serial number before the names, and a row of headings, are not part of the list", () => {
    const rows = parseRoomRows("م\tالفراغ\tالطول\tالعرض\n1\tمطبخ\t4\t3\t2.8\n2\t\tحمام\t2\t1.5", normalizeNumberInput);
    expect(rows).toMatchObject([
      { nameAr: "مطبخ", kind: "KITCHEN", length: "4", width: "3", height: "2.8" },
      { nameAr: "حمام", length: "2", width: "1.5", height: null },
    ]);
    // a room called by a number has its sizes right after it
    expect(parseRoomRows("12\t4\t3", normalizeNumberInput)).toMatchObject([{ nameAr: "12", length: "4", width: "3" }]);
  });
  it("a side written as a sum is worked out", () => {
    expect(parseRoomRows("صالة\t=3.6+1.2\t4*2\t2.8", normalizeNumberInput)?.[0]).toMatchObject({
      length: "4.8",
      width: "8",
    });
  });
  it("one pasted word is not a table; text in a number cell is left empty", () => {
    expect(parseRoomRows("ريسبشن", normalizeNumberInput)).toBeNull();
    expect(parseRoomRows("مطبخ\tكبير\t3", normalizeNumberInput)?.[0]).toMatchObject({ length: null, width: "3" });
  });
});
