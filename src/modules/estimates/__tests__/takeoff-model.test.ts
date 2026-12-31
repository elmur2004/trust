/** The take-off page's form: what people type, paste, read from a file and leave empty, and what goes to the server. */
import { describe, expect, it } from "vitest";
import {
  copyOfRoom,
  extraValue,
  factorValue,
  fieldValue,
  floorsValue,
  floorTimes,
  foldedInvalid,
  followRename,
  fromDraft,
  gapsOf,
  holdsWork,
  invalidAt,
  isBlank,
  isByHand,
  measuredBy,
  measuredLines,
  mergeImport,
  namesNowhere,
  newRoom,
  newRow,
  newSheet,
  NOT_LINKED,
  ownDoorApart,
  openingCount,
  openingOf,
  pasteRooms,
  pasteRows,
  quantitiesOf,
  renamed,
  renameFloor,
  rowTotal,
  ruleForms,
  settled,
  sheetTotal,
  sheetTotals,
  sizeOf,
  sizeValue,
  startForm,
  suggestionsFor,
  sumsOf,
  toDraft,
  toInput,
  unlinked,
  upstandValue,
  withRoom,
  type Form,
  type OpeningForm,
  type RoomForm,
  type RowForm,
  type RuleForm,
  type SheetForm,
} from "../components/takeoff-model";
import type { TakeoffDto } from "../work-repo";

const room = (over: Partial<RoomForm> = {}): RoomForm => ({
  ...newRoom("k1"),
  nameAr: "غرفة نوم",
  kind: "BEDROOM",
  length: "4",
  width: "3",
  height: "3",
  ...over,
});
const opening = (over: Partial<OpeningForm> = {}): OpeningForm => ({
  key: "o1",
  kind: "WINDOW",
  count: "1",
  width: "1.2",
  height: "1.5",
  ...over,
});
const row = (over: Partial<RowForm> = {}): RowForm => ({ ...newRow("r1"), length: "3", width: "2.8", ...over });
const sheet = (over: Partial<SheetForm> = {}): SheetForm => ({
  ...newSheet("s1"),
  nameAr: "مباني طوب",
  rows: [row()],
  ...over,
});
const rule = (over: Partial<RuleForm> = {}): RuleForm => ({ ...NOT_LINKED, measure: "FLOOR_AREA", ...over });
const form = (over: Partial<Form> = {}): Form => ({
  rooms: [room()],
  floors: {},
  sheets: [],
  rules: {},
  upstand: "0.3",
  ...over,
});
const named = { room: (n: number) => `فراغ ${n}`, sheet: (n: number) => `كشف ${n}` };
const keys = () => {
  let n = 0;
  return () => `new${n++}`;
};
const line = (id: string, over: object = {}) => ({
  id,
  description: "بند",
  unitCode: "m2",
  ...NOT_LINKED,
  ...over,
});
/** A room as the server gives it. */
const stored = (over: object = {}) => ({
  ...sizeOf(room()),
  id: "db-r1",
  level: null,
  wallExtra: "0",
  ...over,
});
const data = (lines: object[], over: object = {}) =>
  ({
    editable: true,
    rooms: [],
    sheets: [],
    waterproofUpstand: "0.3",
    sections: [{ titleAr: "أعمال", lines }],
    ...over,
  }) as unknown as TakeoffDto;

describe("one field", () => {
  it("takes Arabic digits, up to 3 decimals, and says when a value is not a number", () => {
    expect(fieldValue("length", "٤٫٢٥")).toBe("4.25");
    expect(fieldValue("length", "4.2505")).toBeNull();
    expect(fieldValue("length", "طويلة")).toBeNull();
    expect(fieldValue("doorCount", "1.5")).toBeNull();
    expect(fieldValue("count", "0")).toBeNull(); // a room row stands for one room at least
  });
  it("takes a sum wherever a size goes, and shows what it comes to once the field is left", () => {
    expect(fieldValue("length", "3.6+1.2")).toBe("4.8");
    expect(fieldValue("perimeter", "(٣٫٦+٤)*2")).toBe("15.2");
    expect(sizeValue("2*2.8")).toBe("5.6");
    expect(settled("3.6+1.2")).toBe("4.8");
    expect(settled("3.6")).toBeNull();
    expect(settled("3.6+")).toBeNull();
    expect(fieldValue("length", "3.6+")).toBeNull();
  });
  it("an empty field is its usual value; an empty side is not measured", () => {
    expect(fieldValue("doorWidth", "")).toBe("0.9");
    expect(fieldValue("count", "")).toBe("1");
    expect(fieldValue("length", "")).toBe("");
    expect(sizeOf(room({ length: "" })).length).toBeNull();
  });
  it("factor is above zero; extra and what is added to the walls may take away", () => {
    expect(factorValue("")).toBe("1");
    expect(factorValue("0")).toBeNull();
    expect(factorValue("1.05")).toBe("1.05");
    expect(extraValue("-4")).toBe("-4");
    expect(extraValue("- 4")).toBe("-4");
    expect(extraValue("")).toBe("0");
    expect(extraValue("x")).toBeNull();
    expect(fieldValue("wallExtra", "-2.5")).toBe("-2.5");
  });
  it("the waterproofing of one room climbs 5 m at most", () => {
    expect(fieldValue("waterproofHeight", "0.15")).toBe("0.15");
    expect(fieldValue("waterproofHeight", "")).toBe("");
    expect(fieldValue("waterproofHeight", "5.1")).toBeNull();
  });
});

describe("a room row", () => {
  it("starts from the one above: floor, ceiling, door and window", () => {
    const above = room({ height: "2.8", doorWidth: "0.8", windowWidth: "1.2", windowHeight: "1.4", length: "9" });
    expect(newRoom("k2", { ...above, level: "الدور الأول", openings: [opening()] })).toMatchObject({
      nameAr: "",
      level: "الدور الأول",
      length: "",
      height: "2.8",
      doorWidth: "0.8",
      windowWidth: "1.2",
      windowHeight: "1.4",
      doorCount: "1",
      openings: [],
    });
  });
  it("a copy has openings of its own", () => {
    const from = room({ openings: [opening()] });
    const copy = copyOfRoom(from, keys());
    expect(copy).toMatchObject({ key: "new0", nameAr: "غرفة نوم", openings: [{ key: "new1", width: "1.2" }] });
  });
  it("its name says its kind until the kind is picked by hand", () => {
    expect(renamed(newRoom("k"), "حمام ضيوف").kind).toBe("BATHROOM");
    expect(renamed({ ...newRoom("k"), kind: "OTHER", kindPicked: true }, "حمام ضيوف").kind).toBe("OTHER");
  });
  it("a row nobody filled is blank and asks for nothing; a named one says what it lacks", () => {
    expect(isBlank(newRoom("k"))).toBe(true);
    expect(gapsOf(newRoom("k"))).toEqual([]);
    expect(gapsOf(room({ width: "", height: "" }))).toEqual(["size", "height"]);
  });
  it("rows pasted from Excel take the place of the row they were pasted in, with its ceiling where they have none", () => {
    const rooms = [room({ key: "a" }), room({ key: "b", nameAr: "", height: "2.9" }), room({ key: "c" })];
    const r = pasteRooms(rooms, 1, "مطبخ\t3.4\t2.8\nحمام\t٢٫٢\t١٫٨\t2.6", keys())!;
    expect(r.added).toBe(2);
    expect(r.rooms.map((x) => x.key)).toEqual(["a", "new0", "new1", "c"]);
    expect(r.rooms[1]).toMatchObject({ nameAr: "مطبخ", kind: "KITCHEN", length: "3.4", width: "2.8", height: "2.9" });
    expect(r.rooms[2]).toMatchObject({ kind: "BATHROOM", length: "2.2", width: "1.8", height: "2.6" });
    expect(pasteRooms(rooms, 0, "مطبخ", () => "x")).toBeNull(); // one word: typed text, not a table
  });
  it("an opening counts once both its sizes are typed; one nobody filled is no opening", () => {
    expect(openingOf(opening({ count: "2" }))).toEqual({ kind: "WINDOW", count: 2, width: "1.2", height: "1.5" });
    expect(openingOf(opening({ height: "" }))).toBeNull();
    expect(openingOf(opening({ width: "0" }))).toBeNull();
    expect([openingCount(""), openingCount("0"), openingCount("1.5")]).toEqual(["1", null, null]);
    const half = room({ openings: [opening({ height: "" })] });
    expect(foldedInvalid(half)).toBe(true);
    expect(foldedInvalid(room({ openings: [opening({ width: "", height: "" })] }))).toBe(false);
  });
});

describe("a floor that repeats", () => {
  const typical = (over: Partial<Form> = {}) =>
    form({
      rooms: [
        room({ key: "g", nameAr: "صالة", level: "الدور الأرضي" }),
        room({ key: "a", level: "الدور المتكرر", count: "2" }),
        room({ key: "b", nameAr: "حمام", level: " الدور المتكرر " }),
      ],
      floors: { "الدور المتكرر": 4 },
      ...over,
    });
  const area = (f: Form) => sumsOf(f.rooms, "0.3", f.floors)[0]!.value.toString();

  it("measures its rooms so many times over, and leaves the other floors alone", () => {
    expect(area(typical({ floors: {} }))).toBe("48");
    expect(area(typical())).toBe("156"); // 12 + 4 × 36
    const on = { l1: rule({ rooms: ["BEDROOM"] }) };
    expect(quantitiesOf(typical({ rules: on }), null, new Set()).l1).toBe("156");
  });
  it("goes to the server with each of its rooms, and comes back as the floor's", () => {
    const sent = toInput(typical(), {}, named)!.rooms;
    expect(sent.map((r) => [r.level, r.count, r.floors])).toEqual([
      ["الدور الأرضي", "1", 1],
      ["الدور المتكرر", "2", 4],
      ["الدور المتكرر", "1", 4],
    ]);
    const rooms = [stored(), stored({ id: "db-r2", level: "الدور المتكرر", count: 2, floors: 4 })];
    expect(startForm(data([], { rooms })).floors).toEqual({ "الدور المتكرر": 4 });
  });
  it("two baths alone on a floor are two baths of one floor", () => {
    const rooms = [stored({ level: "الدور الأول", count: 2 })];
    const f = startForm(data([], { rooms }));
    expect(f.floors).toEqual({});
    expect(f.rooms[0]!.count).toBe("2");
  });
  it("is kept with the work, and belongs to the building a file replaces", () => {
    const at = data([], {});
    expect(fromDraft(at, toDraft(at, typical()))!.floors).toEqual({ "الدور المتكرر": 4 });
    const file = { rooms: [], sheets: [] };
    expect(mergeImport(typical(), file, keys()).floors).toEqual({ "الدور المتكرر": 4 });
    expect(mergeImport(typical(), file, keys(), true).floors).toEqual({});
    // a floor nobody stands on any more is not the one a file brings under its name
    const empty = typical({ rooms: [room({ key: "g", level: "الدور الأرضي" })] });
    expect(mergeImport(empty, file, keys()).floors).toEqual({});
  });
  const to = (f: Form, key: string, level: string) => withRoom(f, { ...f.rooms.find((r) => r.key === key)!, level });
  const times = (f: Form, level: string) => floorTimes(f.floors, level);
  it("is renamed as a whole, and keeps its number; a floor of that name has its own", () => {
    const f = renameFloor(typical(), "الدور المتكرر", " الأدوار من 1 لـ 4 ");
    expect(f.rooms.map((r) => r.level)).toEqual(["الدور الأرضي", "الأدوار من 1 لـ 4", "الأدوار من 1 لـ 4"]);
    expect([times(f, "الأدوار من 1 لـ 4"), area(f)]).toEqual([4, "156"]);
    const joined = renameFloor(typical(), "الدور المتكرر", "الدور الأرضي");
    expect([times(joined, "الدور الأرضي"), area(joined)]).toEqual([1, "48"]);
    for (const same of ["", "  ", "الدور المتكرر "])
      expect(renameFloor(typical(), "الدور المتكرر", same)).toEqual(typical());
  });
  it("a room that moves counts as the floor it goes to: once on a new one, as often as they do beside others", () => {
    const f = typical();
    expect(area(to(f, "a", "الدور الأرضي"))).toBe("84"); // 12 + 24 on the ground floor, 4 × 12
    expect(area(to(f, "g", "الدور المتكرر"))).toBe("192"); // 4 × (12 + 24 + 12)
    const roof = to(f, "b", "روف");
    expect([times(roof, "روف"), area(roof)]).toEqual([1, "120"]); // 12 + 4 × 24 + 12
    // the number of a floor everybody left does not wait there for the next room of that name
    const left = to(to(f, "a", "الدور الأرضي"), "b", "الدور الأرضي");
    expect(area(to(left, "b", "الدور المتكرر"))).toBe("48");
    expect(withRoom(f, { ...f.rooms[0]!, length: "5" }).floors).toBe(f.floors);
  });
  it("rooms of one floor stay together: a room that moves stands last on its floor, a new floor after the old one", () => {
    const f = form({
      rooms: ["a", "b", "c", "d"].map((key) => room({ key, level: key === "d" ? "الأول" : "الأرضي" })),
    });
    const order = (x: Form) => x.rooms.map((r) => r.key).join("");
    expect(order(to(f, "a", "الأول"))).toBe("bcda");
    expect(order(to(f, "d", "الأرضي"))).toBe("abcd");
    expect(order(to(f, "b", "روف"))).toBe("acbd"); // out of the middle
    // at either end of its floor it needn't move: floors given to a plain list, one row after the other
    expect(order(to(f, "a", "بدروم"))).toBe("abcd");
    expect(order(to(f, "c", "الميزانين"))).toBe("abcd");
    expect(order(to(to(f, "a", "بدروم"), "b", "بدروم"))).toBe("abcd");
    expect(order(withRoom(f, { ...f.rooms[1]!, length: "5" }))).toBe("abcd");
    // two floors made one
    const three = to(f, "c", "الثاني");
    expect(order(renameFloor(three, "الأول", "الأرضي"))).toBe("abdc");
  });
  it("alone on its floor, a room takes the number along to a new name, and never to no name", () => {
    const f = form({ rooms: [room({ level: "المتكرر" })], floors: { المتكرر: 5 } });
    expect(area(to(f, "k1", "الدور 1-5"))).toBe("60");
    expect(area(to(f, "k1", ""))).toBe("12");
    // the names of all rooms of a floor cleared one after the other
    const two = form({
      rooms: [room({ key: "a", level: "المتكرر" }), room({ key: "b", level: "المتكرر" })],
      floors: { المتكرر: 5 },
    });
    expect(area(to(to(two, "a", ""), "b", ""))).toBe("24");
  });
  it("is one of up to 99", () => {
    expect(["4", "٤", "99", "", "0", "100", "1.5", "x"].map(floorsValue)).toEqual([
      4,
      4,
      99,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

describe("a measure sheet", () => {
  it("a row comes to what is filled in it, taken away when it is a deduction", () => {
    expect(rowTotal(row({ count: "2" }), "m2")!.toString()).toBe("16.8");
    expect(rowTotal(row({ count: "2", deduct: true }), "m2")!.toString()).toBe("-16.8");
    expect(rowTotal(row({ width: "" }), "m2")!.toString()).toBe("3"); // an area written as one figure
    expect(rowTotal(newRow("x"), "m2")).toBeNull();
    // metres don't look at a width typed while the sheet was in square metres
    expect(rowTotal(row(), "lm")!.toString()).toBe("3");
    expect(rowTotal(row(), "pcs")).toBeNull();
  });
  it("sizes out of sight since the unit was changed measure nothing, and stop nothing", () => {
    const s = sheet({ unitCode: "pcs", rows: [row({ width: "2.8 م" })] });
    expect([...sheetTotals([s]).keys()]).toEqual([]);
    expect(holdsWork(form({ rooms: [newRoom("x")], sheets: [s] }))).toBe(false);
    expect(invalidAt(form({ sheets: [s] }))).toBeNull();
    // its line keeps the quantity it has, as the server does for a sheet with no rows
    const on = { l1: rule({ measure: "SHEET", sheet: "s1" }) };
    expect(quantitiesOf(form({ sheets: [s], rules: on }), null, new Set()).l1).toBeNull();
  });
  it("adds up its rows and never goes below zero", () => {
    const s = sheet({ rows: [row(), row({ key: "r2", length: "0.9", width: "2.2", deduct: true }), newRow("r3")] });
    expect(sheetTotal(s).toString()).toBe("6.42"); // 3 × 2.8 − 0.9 × 2.2
    expect(sheetTotal(sheet({ rows: [row({ deduct: true })] })).toString()).toBe("0");
    expect([...sheetTotals([s, sheet({ key: "s2", rows: [newRow("r")] })]).keys()]).toEqual(["s1"]);
  });
  it("takes rows pasted from Excel: words, then the sizes of its unit, then the number", () => {
    const s = sheet({ rows: [row({ key: "a" }), newRow("b"), row({ key: "c" })] });
    const r = pasteRows(s, 1, "الريسبشن\tحائط 1\t٣٫٥\t2.8\t1\t9.8\nالطرقة\tخصم باب\t0.9\t2.2", keys())!;
    expect(r.added).toBe(2);
    expect(r.sheet.rows.map((x) => x.key)).toEqual(["a", "new0", "new1", "c"]);
    expect(r.sheet.rows[1]).toMatchObject({
      place: "الريسبشن",
      label: "حائط 1",
      deduct: false,
      length: "3.5",
      width: "2.8",
      count: "1",
    });
    expect(r.sheet.rows[2]).toMatchObject({ place: "الطرقة", label: "خصم باب", deduct: true, count: "" });
    expect(pasteRows(s, 0, "حائط", keys())).toBeNull();
    expect(pasteRows(s, 0, "المكان\tالبيان\nالطول\tالعرض", keys())).toBeNull(); // headings alone
  });
  it("a serial number before the words is not a size", () => {
    const paste = (text: string) => pasteRows(sheet({ rows: [newRow("b")] }), 0, text, keys())!.sheet;
    const s = paste("م\tالبيان\tالطول\tالارتفاع\n1\tحائط الريسبشن\t3.5\t2.8\t1\n2\t\tحائط الطرقة\t2\t2.8");
    expect(s.rows).toMatchObject([
      { label: "حائط الريسبشن", length: "3.5", width: "2.8", count: "1" },
      { label: "حائط الطرقة", length: "2", width: "2.8", count: "" },
    ]);
    expect(sheetTotal(s).toString()).toBe("15.4");
    // sizes alone: the first one is a size
    expect(paste("3\t2.8").rows).toMatchObject([{ label: "", length: "3", width: "2.8" }]);
  });
  it("its lines keep nothing of it once it is removed", () => {
    const rules = { l1: rule({ measure: "SHEET", sheet: "s1", factor: "1.05" }), l2: rule() };
    expect(unlinked(rules, "s1")).toEqual({ l1: NOT_LINKED, l2: rule() });
  });
});

describe("figures while typing", () => {
  it("the four sums skip blank rows", () => {
    // 4 × 3 × 3 m with a 0.9 × 2.2 door
    expect(sumsOf([room(), newRoom("k2")], "0.3").map((s) => [s.measure, s.value.toString()])).toEqual([
      ["FLOOR_AREA", "12"],
      ["CEILING_AREA", "12"],
      ["WALL_AREA", "40.02"],
      ["SKIRTING", "13.1"],
    ]);
  });
  it("a rule gives a quantity only when there is something to measure", () => {
    const sizes = [sizeOf(room())];
    expect(measuredBy(rule({ factor: "1.1", extra: "2" }), sizes, "0.3", null)).toBe("15.2");
    expect(measuredBy(rule(), [], "0.3", null)).toBeNull();
    expect(measuredBy(rule({ measure: null }), sizes, "0.3", null)).toBeNull();
    expect(measuredBy(rule({ factor: "abc" }), sizes, "0.3", null)).toBeNull();
    expect(measuredBy(rule({ measure: "UNIT_AREA" }), [], "0.3", "120")).toBe("120");
    expect(measuredBy(rule({ measure: "UNIT_AREA" }), sizes, "0.3", null)).toBeNull();
  });
  it("a line on a sheet takes its total, and nothing while the sheet is empty", () => {
    const totals = sheetTotals([sheet()]);
    const on = rule({ measure: "SHEET", sheet: "s1", factor: "1.05" });
    expect(measuredBy(on, [], "0.3", null, totals)).toBe("8.82");
    expect(measuredBy({ ...on, sheet: "s2" }, [], "0.3", null, totals)).toBeNull();
  });
  it("a line whose rooms or sheet are gone goes to zero, if they had given it its quantity", () => {
    const saved = data(
      [
        line("rooms", { measure: "FLOOR_AREA" }),
        line("sheet", { measure: "SHEET", sheet: "db1" }),
        line("not yet", { measure: "SHEET", sheet: "db2" }),
        line("typed", { measure: "FLOOR_AREA", manual: true }),
        line("area", { measure: "UNIT_AREA" }),
        line("free"),
      ],
      {
        rooms: [stored()],
        sheets: [
          { id: "db1", nameAr: "مباني", unitCode: "m2", rows: [{ length: "3", width: "2" }] },
          { id: "db2", nameAr: "هدم", unitCode: "m2", rows: [] },
        ],
        unitArea: null,
      },
    );
    const before = measuredLines(saved);
    expect([...before]).toEqual(["rooms", "sheet"]);
    const now = form({ rooms: [newRoom("x")], sheets: [], rules: ruleForms(saved) });
    expect(quantitiesOf(now, null, before)).toEqual({
      rooms: "0",
      sheet: "0",
      "not yet": null,
      typed: null,
      area: null,
      free: null,
    });
    // tied to nothing, a line keeps the figure it has
    expect(quantitiesOf({ ...now, rules: unlinked(now.rules, "db1") }, null, before).sheet).toBeNull();
  });
  it("a line on one room by name measures that one, and says when there is no such room", () => {
    const rooms = [
      room({ key: "a", nameAr: "حمام الماستر", kind: "BATHROOM", length: "2", width: "2" }),
      room({ key: "b", nameAr: "الحمام الرئيسي", kind: "BATHROOM" }),
    ];
    const on = rule({ names: ["حمام غرفة الماستر"] });
    expect(measuredBy(on, rooms.map(sizeOf), "0.3", null)).toBe("4");
    const called = rooms.map((r) => r.nameAr);
    expect(namesNowhere(on, called)).toEqual([]);
    const guests = rule({ names: ["حمام الضيوف"] });
    expect(namesNowhere(guests, called)).toEqual(["حمام الضيوف"]);
    // measured from the whole unit or from a list, a line asks for no room
    for (const measure of ["UNIT_AREA", "SHEET", null] as const)
      expect(namesNowhere({ ...guests, measure }, called)).toEqual([]);
  });
  it("a room without a name is measured under the name it is saved with", () => {
    const f = form({
      rooms: [newRoom("x"), room({ nameAr: " " })],
      rules: { l1: rule({ names: ["فراغ 1"] }), l2: rule({ names: ["فراغ 2"] }) },
    });
    expect(quantitiesOf(f, null, new Set(), named.room)).toEqual({ l1: "12", l2: "0" });
    expect(toInput(f, {}, named)!.rooms.map((r) => r.nameAr)).toEqual(["فراغ 1"]);
  });
  it("a room that gets another name keeps its lines, unless another room still has the old one", () => {
    const f = form({
      rooms: [room({ nameAr: "حمام الأولاد" })],
      rules: { l1: rule({ names: ["حمام الضيوف"] }), l2: rule() },
    });
    expect(followRename(f, "حمام الضيوف", "حمام الأولاد ").rules.l1!.names).toEqual(["حمام الأولاد"]);
    const two = form({ ...f, rooms: [...f.rooms, room({ key: "k2", nameAr: "حمام الضيوف" })] });
    expect(followRename(two, "حمام الضيوف", "حمام الأولاد")).toBe(two);
    expect(followRename(f, "", "حمام الأولاد")).toBe(f);
  });
});

describe("what is saved", () => {
  it("blank rows are left out, a nameless room gets a name, and only changed rules are sent", () => {
    const saved = { l1: rule(), l2: rule({ measure: "WALL_AREA" }) };
    const input = toInput(
      form({
        rooms: [room({ nameAr: " " }), newRoom("k2"), room({ key: "k3", nameAr: "ليفنج ", level: "الأرضي" })],
        rules: { ...saved, l2: rule({ measure: "WALL_AREA", factor: "1.05", names: ["ليفنج"] }) },
        upstand: "",
      }),
      saved,
      named,
    )!;
    expect(input.waterproofUpstand).toBe("0");
    expect(input.rooms.map((r) => [r.nameAr, r.level])).toEqual([
      ["فراغ 1", null],
      ["ليفنج", "الأرضي"],
    ]);
    expect(input.rules).toEqual([
      {
        lineId: "l2",
        measure: "WALL_AREA",
        sheet: null,
        rooms: [],
        names: ["ليفنج"],
        factor: "1.05",
        extra: "0",
        manual: false,
      },
    ]);
  });
  it("sheets go with their filled rows; one nobody filled goes only when a line waits for it", () => {
    const input = toInput(
      form({
        sheets: [
          sheet({ id: "db1", nameAr: " ", rows: [row({ place: " الريسبشن " }), newRow("r2")] }),
          sheet({ key: "s2", nameAr: "", rows: [newRow("r3")] }),
          sheet({ key: "s3", nameAr: "", rows: [newRow("r4")] }),
        ],
        rules: { l1: rule({ measure: "SHEET", sheet: "s1" }), l2: rule({ measure: "SHEET", sheet: "s3" }) },
      }),
      {},
      named,
    )!;
    expect(input.sheets).toEqual([
      {
        key: "s1",
        id: "db1",
        nameAr: "كشف 1",
        unitCode: "m2",
        rows: [{ place: "الريسبشن", label: null, deduct: false, count: "", length: "3", width: "2.8", height: "" }],
      },
      { key: "s3", id: null, nameAr: "كشف 2", unitCode: "m2", rows: [] },
    ]);
    // untied behind the page's back, the line would keep the quantity the page says is gone
    expect(input.rules.map((r) => [r.lineId, r.measure, r.sheet])).toEqual([
      ["l1", "SHEET", "s1"],
      ["l2", "SHEET", "s3"],
    ]);
  });
  it("a size typed before the unit was changed stays in the form and is not sent", () => {
    const rows = [row({ height: "0.2" }), row({ key: "r2", length: "", width: "", height: "4" })];
    const sent = (unitCode: string) => toInput(form({ sheets: [sheet({ unitCode, rows })] }), {}, named)!.sheets[0]!;
    expect(sent("m3").rows.map((r) => r.height)).toEqual(["0.2", "4"]);
    expect(sent("m2").rows).toEqual([expect.objectContaining({ length: "3", width: "2.8", height: "" })]);
  });
  it("nothing is sent while something typed is not a number", () => {
    const of = (over: Partial<Form>) => toInput(form(over), {}, named);
    expect(of({ rooms: [room({ width: "3x" })] })).toBeNull();
    expect(of({ rules: { l1: rule({ factor: "0" }) } })).toBeNull();
    expect(of({ upstand: "abc" })).toBeNull();
    expect(of({ sheets: [sheet({ rows: [row({ length: "3x" })] })] })).toBeNull();
    expect(of({ rooms: [room({ openings: [opening({ width: "" })] })] })).toBeNull();
    expect(of({})).not.toBeNull();
  });
});

describe("the first thing that is not a number", () => {
  it("is named wherever it is, and the folded part of a room is opened for it", () => {
    const rooms = [room(), room({ key: "k2", nameAr: "مطبخ", doorWidth: "0.9م" })];
    expect(invalidAt(form({ rules: { l1: rule() } }))).toBeNull();
    expect(invalidAt(form({ rooms }))).toEqual({ in: "room", index: 1, why: "number" });
    const why = (over: Partial<RoomForm>) => invalidAt(form({ rooms: [room(over)] }))?.why;
    expect(why({ lightPoints: "1.5" })).toBe("whole");
    expect(why({ waterproofHeight: "15" })).toBe("upstand");
    expect(why({ openings: [opening({ width: "" })] })).toBe("opening");
    expect(rooms.map(foldedInvalid)).toEqual([false, true]);
    expect(foldedInvalid(room({ length: "x" }))).toBe(false); // in plain sight already
    expect(invalidAt(form({ rules: { l1: rule(), l2: rule({ factor: "0" }) } }))).toEqual({
      in: "line",
      id: "l2",
      why: "factor",
    });
    expect(invalidAt(form({ rules: { l1: rule({ extra: "x" }) } }))?.why).toBe("number");
    expect(invalidAt(form({ upstand: "x" }))).toEqual({ in: "upstand", why: "upstand" });
    expect(["", "0.3", "5", "5.5"].map(upstandValue)).toEqual(["0", "0.3", "5", null]);
    const sheets = [sheet(), sheet({ key: "s2", rows: [row(), row({ key: "r2", count: "a" })] })];
    expect(invalidAt(form({ sheets }))).toEqual({ in: "sheet", index: 1, row: 1, why: "number" });
  });
});

describe("work kept while the page is left", () => {
  const typed = form({
    sheets: [sheet()],
    rules: { l1: rule(), l2: NOT_LINKED },
    upstand: "0.5",
  });
  it("comes back as typed, on the lines there are now", () => {
    const kept = toDraft(data([line("l1"), line("l2")]), typed);
    const back = fromDraft(data([line("l1"), line("l3")]), kept)!;
    expect(back.rooms).toEqual(typed.rooms);
    expect(back.sheets).toEqual(typed.sheets);
    expect(back.upstand).toBe("0.5");
    expect(Object.keys(back.rules)).toEqual(["l1", "l3"]);
    expect(back.rules.l1!.measure).toBe("FLOOR_AREA");
  });
  it("is dropped when what is measured changed since, when the version is closed, or when it can't be read", () => {
    const at = (over: object = {}) => data([line("l1")], over);
    const kept = toDraft(at(), typed);
    expect(fromDraft(at({ waterproofUpstand: "0.4" }), kept)).toBeNull();
    expect(fromDraft(at({ sheets: [{ id: "s9" }] }), kept)).toBeNull();
    expect(fromDraft(at({ editable: false }), kept)).toBeNull();
    expect(fromDraft(at(), "{")).toBeNull();
    expect(fromDraft(at(), null)).toBeNull();
  });
});

describe("a take-off file read into the form", () => {
  it("puts a file's rooms with the floors that stand there already", () => {
    const had = form({ rooms: ["a", "b"].map((key) => room({ key, level: key === "b" ? "الأول" : "الأرضي" })) });
    const f = mergeImport(had, { rooms: [fileRoom("حمام", { level: "الأرضي" })], sheets: [] }, keys());
    expect(f.rooms.map((r) => r.level)).toEqual(["الأرضي", "الأرضي", "الأول"]);
    expect(f.rooms.map((r) => r.key)).toEqual(["a", "new0", "b"]);
  });
  const fileRoom = (nameAr: string, over: object = {}) => ({
    nameAr,
    kind: "BATHROOM" as const,
    level: null,
    length: "2",
    width: "1.8",
    height: "2.8",
    floorArea: null,
    perimeter: null,
    wallExtra: "0",
    openings: [{ kind: "DOOR" as const, count: 1, width: "0.8", height: "2.2" }],
    ...over,
  });
  const fileSheet = (nameAr: string, unitCode = "m2", length = "5") => ({
    nameAr,
    unitCode,
    rows: [{ place: "الريسبشن", label: null, deduct: false, count: null, length, width: "2", height: null }],
  });

  it("rooms come with their own openings only, and the row nobody filled goes", () => {
    const f = mergeImport(
      form({ rooms: [newRoom("first")] }),
      { rooms: [fileRoom("حمام الماستر")], sheets: [fileSheet("جبس")] },
      keys(),
    );
    expect(f.rooms).toHaveLength(1);
    // the usual door is not counted beside the one the file has
    expect(f.rooms[0]).toMatchObject({ nameAr: "حمام الماستر", doorCount: "0", openings: [{ width: "0.8" }] });
    expect(f.sheets).toMatchObject([{ id: null, nameAr: "جبس", unitCode: "m2", rows: [{ length: "5", width: "2" }] }]);
    expect(holdsWork(f)).toBe(true);
    expect(holdsWork(form({ rooms: [newRoom("first")] }))).toBe(false);
  });
  it("added: a file read again corrects its own rooms and sheets, and leaves the others", () => {
    const had = form({
      rooms: [room(), room({ key: "k2", nameAr: "حمام الماستر", kind: "BATHROOM", tileHeight: "2.4", length: "9" })],
      sheets: [sheet({ id: "db1", nameAr: "جبس" }), sheet({ key: "s2", id: "db2", nameAr: "أبواب", unitCode: "pcs" })],
      rules: { l1: rule({ measure: "SHEET", sheet: "s1" }) },
    });
    const f = mergeImport(
      had,
      { rooms: [fileRoom("حمام غرفة الماستر")], sheets: [fileSheet("جبس"), fileSheet("جبس", "lm")] },
      keys(),
    );
    expect(f.rooms.map((r) => [r.nameAr, r.length, r.tileHeight])).toEqual([
      ["غرفة نوم", "4", ""],
      ["حمام غرفة الماستر", "2", "2.4"], // what the file doesn't say stays
    ]);
    expect(f.sheets.map((s) => [s.key, s.id, s.nameAr, s.unitCode, s.rows[0]?.length])).toEqual([
      ["s1", "db1", "جبس", "m2", "5"],
      ["s2", "db2", "أبواب", "pcs", "3"],
      ["new4", null, "جبس", "lm", "5"], // another unit is another sheet
    ]);
    expect(f.rules).toBe(had.rules);
  });
  it("two rooms of one name are two rooms when the file is read again, each with what was typed for it", () => {
    const two = [fileRoom("غرفة نوم", { length: "4" }), fileRoom("غرفة نوم", { length: "5" })];
    const first = mergeImport(form({ rooms: [newRoom("x")] }), { rooms: two, sheets: [] }, keys());
    const had = { ...first, rooms: first.rooms.map((r, i) => (i ? { ...r, count: "3", tileHeight: "2.4" } : r)) };
    const again = mergeImport(had, { rooms: two, sheets: [] }, keys());
    expect(again.rooms.map((r) => [r.key, r.length, r.count, r.tileHeight])).toEqual(
      had.rooms.map((r) => [r.key, r.length, r.count, r.tileHeight]),
    );
    // one more of that name in the file is a new one; one less is gone
    const more = mergeImport(had, { rooms: [...two, fileRoom("غرفة نوم")], sheets: [] }, keys());
    expect(more.rooms.map((r) => r.count)).toEqual(["1", "3", "1"]);
    expect(mergeImport(had, { rooms: two.slice(0, 1), sheets: [] }, keys()).rooms).toHaveLength(1);
  });
  it("replacing: the lines follow what they measure again, without the first apartment's own figures", () => {
    const rules = {
      typed: rule({ manual: true }),
      more: rule({ extra: "4" }),
      plain: rule({ factor: "1.1" }),
      free: NOT_LINKED,
    };
    expect(Object.values(rules).map(isByHand)).toEqual([true, true, false, false]);
    const file = { rooms: [fileRoom("حمام", { length: "6", width: "5" })], sheets: [] };
    const f = mergeImport(form({ rules }), file, keys(), true);
    expect(f.rules).toEqual({ ...rules, typed: rule(), more: rule() });
    expect(quantitiesOf(f, null, new Set())).toMatchObject({ typed: "30", more: "30", plain: "33" });
    // the same apartment again: what a person typed stays
    expect(mergeImport(form({ rules }), file, keys()).rules).toBe(rules);
  });
  it("a sheet with nothing in it yet stays while a line waits for it", () => {
    const empty = [sheet({ key: "new", nameAr: "", rows: [] }), sheet({ key: "idle", nameAr: "", rows: [] })];
    const had = form({ sheets: empty, rules: { l1: rule({ measure: "SHEET", sheet: "new" }) } });
    for (const replace of [false, true])
      expect(mergeImport(had, { rooms: [fileRoom("حمام")], sheets: [] }, keys(), replace).sheets).toMatchObject([
        { key: "new" },
      ]);
  });
  it("replacing: another apartment takes the place of all there was; an old sheet stays tied, empty", () => {
    const had = form({
      rooms: [room()],
      sheets: [sheet({ nameAr: "جبس" }), sheet({ key: "s2", nameAr: "أبواب" })],
    });
    const f = mergeImport(had, { rooms: [fileRoom("حمام")], sheets: [fileSheet("جبس")] }, keys(), true);
    expect(f.rooms.map((r) => r.nameAr)).toEqual(["حمام"]);
    const rows = (x: Form) => x.sheets.map((s) => [s.key, s.rows.length]);
    expect(rows(f)).toEqual([
      ["s1", 1],
      ["s2", 0],
    ]);
    // nothing of the old apartment stays because the file has none of its kind
    const sheetsOnly = mergeImport(had, { rooms: [], sheets: [fileSheet("جبس")] }, keys(), true);
    expect(sheetsOnly.rooms.map(isBlank)).toEqual([true]);
    const roomsOnly = mergeImport(had, { rooms: [fileRoom("حمام")], sheets: [] }, keys(), true);
    expect(rows(roomsOnly)).toEqual([
      ["s1", 0],
      ["s2", 0],
    ]);
  });
  it("added: a file with sheets alone leaves the rooms", () => {
    const f = mergeImport(form(), { rooms: [], sheets: [fileSheet("جبس")] }, keys());
    expect(f.rooms.map((r) => r.nameAr)).toEqual(["غرفة نوم"]);
  });
});

describe("what the lines are tied to", () => {
  const gypsum = line("l1", { description: "أسقف جبس بورد أبيض" });
  const floors = line("l2", { description: "سيراميك أرضيات الحمام" });
  const rooms = [room({ nameAr: "حمام الماستر", kind: "BATHROOM" })];
  const sheets = [sheet({ nameAr: "جبس بورد أبيض", rows: [row({ place: "الريسبشن" })] })];

  it("a sheet about the same work first, or else the rooms the line names", () => {
    const links = suggestionsFor(
      data([gypsum, floors]),
      form({ rooms, sheets, rules: { l1: NOT_LINKED, l2: NOT_LINKED } }),
    );
    expect(links.l1).toEqual({ ...NOT_LINKED, measure: "SHEET", sheet: "s1" });
    expect(links.l2).toMatchObject({ measure: "FLOOR_AREA", rooms: ["BATHROOM"] });
  });
  it("a first guess nobody touched gives way to a sheet; a rule changed by hand does not", () => {
    const guessed = suggestionsFor(data([gypsum]), form({ rules: {} })).l1!;
    expect(guessed.measure).toBe("CEILING_AREA");
    const at = (r: RuleForm) => suggestionsFor(data([gypsum]), form({ rooms, sheets, rules: { l1: r } }));
    expect(at(guessed).l1).toMatchObject({ measure: "SHEET", sheet: "s1" });
    expect(at({ ...guessed, factor: "1.05" })).toEqual({});
    expect(at({ ...guessed, manual: true })).toEqual({});
  });
  it("a template's plain measure gives way to the sheet of that very work, and to nothing else", () => {
    const plain = rule({ measure: "PERIMETER", rooms: ["RECEPTION"] });
    const at = (r: RuleForm, s = sheets) =>
      suggestionsFor(data([gypsum]), form({ rooms, sheets: s, rules: { l1: r } }));
    expect(at(plain).l1).toEqual({ ...NOT_LINKED, measure: "SHEET", sheet: "s1" });
    // waste or a depth in the rule is the office's own knowledge; without such a sheet the rule is not guessed again
    expect(at({ ...plain, factor: "1.1" })).toEqual({});
    expect(at({ ...plain, extra: "-2" })).toEqual({});
    expect(at(plain, [])).toEqual({});
  });
  it("a line tied to a sheet with nothing in it is open to one that has", () => {
    const old = sheet({ key: "old", nameAr: "جبس الشقة القديمة", rows: [] });
    const on = { l1: rule({ measure: "SHEET", sheet: "old" }) };
    const at = (xs: SheetForm[]) => suggestionsFor(data([gypsum]), form({ rooms, sheets: xs, rules: on }));
    expect(at([old, ...sheets]).l1).toMatchObject({ measure: "SHEET", sheet: "s1" });
    expect(at([{ ...old, rows: [row()] }, ...sheets])).toEqual({});
  });
  it("says nothing twice: a line that has the suggestion already is not counted", () => {
    const f = form({ rooms, rules: { l2: NOT_LINKED } });
    const links = suggestionsFor(data([floors]), f);
    expect(suggestionsFor(data([floors]), { ...f, rules: links })).toEqual({});
  });
  it("a floor another line tiles leaves the walls alone, also where the first guess had the floor with them", () => {
    const kitchen = line("l3", { description: "حوائط وأرضيات بورسلين المطبخ" });
    const all = line("l4", { description: "سيراميك أرضيات الريسبشن والمطبخ" });
    const whole = rule({ measure: "FLOOR_AND_WALL_TILES", rooms: ["KITCHEN"] });
    const at = (lines: object[], r: RuleForm) =>
      suggestionsFor(data(lines), form({ rooms, rules: { l3: r, l4: rule({ rooms: ["KITCHEN", "RECEPTION"] }) } })).l3;
    expect(at([kitchen, all], whole)).toEqual({ ...whole, measure: "WALL_TILES" });
    expect(at([kitchen, all], { ...whole, factor: "1.05" })).toBeUndefined();
    // that line is gone since: the floor comes back
    expect(at([kitchen], { ...whole, measure: "WALL_TILES" })).toEqual(whole);
    // somebody left it the walls, as a line that names no rooms measures every floor: it stays so
    const every = line("l4", { description: "بورسلين أرضيات" });
    const walls = { ...whole, measure: "WALL_TILES" as const };
    const kitchens = [room({ nameAr: "المطبخ", kind: "KITCHEN" })];
    const among = (l4: RuleForm) =>
      suggestionsFor(data([kitchen, every]), form({ rooms: kitchens, rules: { l3: walls, l4 } })).l3;
    expect(among(rule())).toBeUndefined();
    expect(among(rule({ rooms: ["BEDROOM"] }))).toEqual(whole);
  });
  it("one sheet is not given to a second line", () => {
    const again = line("l3", { description: "أسقف جبس بورد أبيض للطرقة" });
    const f = form({ sheets, rules: { l1: rule({ measure: "SHEET", sheet: "s1" }), l3: NOT_LINKED } });
    expect(suggestionsFor(data([gypsum, again]), f).l3?.measure).not.toBe("SHEET");
  });
});

describe("the threshold of the apartment's own door", () => {
  const rooms = line("rooms", { description: "عتب رخام للغرف والحمامات" });
  const ownDoor = line("own", { description: "عتب رخام أمام باب الشقة" });
  const at = (label: string, key = label) => row({ key, label, length: "1", width: "0.2" });
  const marble = sheet({ nameAr: "رخام — معابر الرخام", rows: [at("(باب شقه)"), at("حمام رئيسي"), at("غرفه ماستر")] });
  const listed = (f: Form) => f.sheets.map((s) => [s.nameAr, s.rows.map((r) => r.label)]);

  it("leaves the list of all the thresholds for a line of its own", () => {
    const apart = ownDoorApart(data([rooms, ownDoor]), form({ sheets: [marble] }), keys());
    expect(listed(apart)).toEqual([
      ["رخام — معابر الرخام", ["حمام رئيسي", "غرفه ماستر"]],
      ["رخام — معابر الرخام — باب الشقة", ["(باب شقه)"]],
    ]);
    const flat = [room({ nameAr: "الحمام الرئيسي", kind: "BATHROOM" }), room({ nameAr: "غرفة الماستر" })];
    const links = suggestionsFor(data([rooms, ownDoor]), { ...apart, rooms: flat });
    expect([links.rooms!.sheet, links.own!.sheet]).toEqual(apart.sheets.map((s) => s.key));
  });
  it("stays where it is while no line asks for it, or when it is all there is", () => {
    const same = (asks: object, of: SheetForm) => {
      const f = form({ sheets: [of] });
      expect(ownDoorApart(data([asks]), f, keys())).toBe(f);
    };
    same(rooms, marble);
    same(ownDoor, { ...marble, rows: [at("باب الشقة")] });
    same(line("own", { description: "باب مصفح لباب الشقة", unitCode: "pcs" }), marble);
  });
  it("is taken out of a list of thresholds only, and what an opening takes away stays where it is", () => {
    const own = [line("own", { description: "عتب رخام أمام باب الشقة" })];
    const rest = row({ key: "wall", label: "الريسبشن", length: "10", width: "3" });
    const stays = (nameAr: string, rows: RowForm[]) => {
      const f = form({ sheets: [sheet({ nameAr, rows })] });
      expect(ownDoorApart(data(own), f, keys())).toBe(f);
    };
    stays("مباني", [rest, { ...at("باب الشقة"), deduct: true }]);
    stays("مباني", [rest, at("فوق باب الشقة")]);
    stays("أبواب", [rest, at("باب الشقة")]);
    stays("رخام", [rest, { ...at("باب الشقة"), deduct: true }]);
  });
  it("goes with its line wherever it is said to stand", () => {
    const rows = [row({ key: "own", place: "المدخل", label: "باب الشقة" }), at("حمام رئيسي")];
    const d = data([rooms, ownDoor]);
    const apart = ownDoorApart(d, form({ sheets: [{ ...marble, rows }] }), keys());
    expect(suggestionsFor(d, { ...apart, rooms: [] }).own).toMatchObject({ sheet: apart.sheets[1]!.key });
  });
  it("the file read again finds the list its line is tied to", () => {
    const d = data([rooms, ownDoor]);
    const once = ownDoorApart(d, form({ sheets: [marble] }), keys());
    const again = ownDoorApart(d, { ...once, sheets: [marble, { ...once.sheets[1]!, rows: [] }] }, keys());
    expect(listed(again)).toEqual(listed(once));
    expect(again.sheets[1]!.key).toBe(once.sheets[1]!.key);
  });
});
