/** A floor paid twice, or not at all: what the take-off page says of the lines of tiles. */
import { describe, expect, it } from "vitest";
import { floorNotes } from "../components/floor-notes";
import { newRoom, newSheet, NOT_LINKED, type Form, type RoomForm, type RuleForm } from "../components/takeoff-model";
import { kindOfName } from "../room-words";
import type { TakeoffDto } from "../work-repo";

const room = (nameAr: string): RoomForm => ({
  ...newRoom(nameAr),
  nameAr,
  kind: kindOfName(nameAr),
  length: "3",
  width: "2",
});
const [reception, kitchen, bath] = ["الريسبشن", "المطبخ", "الحمام الرئيسي"];
const FLAT = [reception, kitchen, bath].map(room);

/** Lines as `[words, rule, quantity]`; what is said of them, by their place in the list. */
type Asked = [description: string, rule: Partial<RuleForm>, qty?: string];
const said = (lines: Asked[], over: Partial<Form> = {}) => {
  const data = {
    sections: [
      {
        titleAr: "أرضيات",
        lines: lines.map(([description, , qty = "10"], i) => ({ id: `${i}`, description, qty, unitCode: "m2" })),
      },
    ],
  } as unknown as TakeoffDto;
  const rules = Object.fromEntries(lines.map(([, rule], i) => [`${i}`, { ...NOT_LINKED, ...rule }]));
  const { lines: notes, bare } = floorNotes(data, {
    rooms: FLAT,
    floors: {},
    sheets: [],
    rules,
    upstand: "0.3",
    ...over,
  });
  return { notes: Object.fromEntries([...notes].map(([id, n]) => [id, [n.is, ...n.rooms].join(" ")])), bare };
};
const FLOORS = "سيراميك أرضيات الريسبشن والمطبخ";
const KITCHEN = "حوائط وأرضيات بورسلين المطبخ";
const BATH = "حوائط وأرضيات بورسلين الحمام الرئيسي";
const floorsOfBoth: Partial<RuleForm> = { measure: "FLOOR_AREA", rooms: ["RECEPTION", "KITCHEN"] };
const bathWhole: Partial<RuleForm> = { measure: "FLOOR_AND_WALL_TILES", names: [bath] };

describe("a floor and the lines of tiles", () => {
  it("measured in another line: here are the walls alone, and nothing is wrong", () => {
    const walls: Partial<RuleForm> = { measure: "WALL_TILES", rooms: ["KITCHEN"] };
    expect(
      said([
        [FLOORS, floorsOfBoth],
        [KITCHEN, walls],
        [BATH, bathWhole],
      ]),
    ).toEqual({
      notes: { 1: `elsewhere ${kitchen}` },
      bare: [],
    });
  });
  it("measured in two lines is said at both", () => {
    const whole: Partial<RuleForm> = { measure: "FLOOR_AND_WALL_TILES", rooms: ["KITCHEN"] };
    expect(
      said([
        [FLOORS, floorsOfBoth],
        [KITCHEN, whole],
      ]).notes,
    ).toEqual({
      0: `twice ${kitchen}`,
      1: `twice ${kitchen}`,
    });
    // whatever each of them lays on it
    expect(
      said([
        ["بورسلين أرضيات", { measure: "FLOOR_AREA" }],
        ["باركيه HDF للريسبشن", { measure: "FLOOR_AREA", rooms: ["RECEPTION"] }],
        ["بورسلين أسفل الباركيه", { measure: "FLOOR_AREA", rooms: ["RECEPTION"] }],
      ]).notes,
    ).toEqual({ 0: `twice ${reception}`, 1: `twice ${reception}` });
    // bought in one and laid in the other
    expect(
      said([
        ["توريد سيراميك أرضيات المطبخ", floorsOfBoth],
        ["مصنعية تركيب سيراميك أرضيات المطبخ", floorsOfBoth],
        ["توريد باركيه للمطبخ", {}, "0"],
      ]).notes,
    ).toEqual({});
  });
  it("promised by a line and measured in none", () => {
    const walls: Partial<RuleForm> = { measure: "WALL_TILES", names: [bath] };
    expect(
      said([
        [FLOORS, floorsOfBoth],
        [BATH, walls],
      ]),
    ).toEqual({ notes: { 1: `nowhere ${bath}` }, bare: [bath] });
    // walls and nothing else is what this one says
    expect(said([["حوائط بورسلين الحمام الرئيسي", walls]]).notes).toEqual({});
  });
  it("a quantity typed by hand holds the floors its words name, and nothing while it is zero", () => {
    const walls: Partial<RuleForm> = { measure: "WALL_TILES", rooms: ["KITCHEN"] };
    const typed: Partial<RuleForm> = { ...floorsOfBoth, manual: true };
    expect(
      said([
        [FLOORS, typed],
        [KITCHEN, walls],
      ]).notes,
    ).toEqual({ 1: `elsewhere ${kitchen}` });
    expect(
      said([
        [FLOORS, {}],
        [KITCHEN, walls],
      ]).notes,
    ).toEqual({ 1: `elsewhere ${kitchen}` });
    expect(
      said([
        [FLOORS, {}, "0"],
        [KITCHEN, walls],
      ]).notes,
    ).toEqual({ 1: `nowhere ${kitchen}` });
    // it doesn't say whose floors: they may be these
    expect(
      said([
        ["سيراميك أرضيات", {}],
        [KITCHEN, walls],
      ]),
    ).toEqual({ notes: {}, bare: [] });
  });
  it("a line on a sheet holds the floors of the rooms in it", () => {
    const sheet = { ...newSheet("s1"), nameAr: "بلاط — أرضيات" };
    const row = sheet.rows[0]!;
    const sheets = [
      {
        ...sheet,
        rows: [
          { ...row, place: "الدور الأول · المطبخ" },
          { ...row, key: "r2", label: "ريسبشن" },
        ],
      },
    ];
    const onSheet: Partial<RuleForm> = { measure: "SHEET", sheet: "s1" };
    const whole: Partial<RuleForm> = { measure: "FLOOR_AND_WALL_TILES", rooms: ["KITCHEN"] };
    expect(
      said(
        [
          [FLOORS, onSheet],
          [KITCHEN, whole],
        ],
        { sheets },
      ),
    ).toEqual({
      notes: { 0: `twice ${kitchen}`, 1: `twice ${kitchen}` },
      bare: [bath],
    });
  });
});

describe("rooms whose floor is in no line", () => {
  it("are named once some line measures floors, whatever they are made of", () => {
    expect(said([[FLOORS, floorsOfBoth]]).bare).toEqual([bath]);
    expect(
      said([
        [FLOORS, floorsOfBoth],
        ["رخام أرضيات الحمام الرئيسي", { measure: "FLOOR_AREA", names: [bath] }],
      ]).bare,
    ).toEqual([]);
    expect(said([["باركيه HDF للريسبشن", { measure: "FLOOR_AREA", rooms: ["RECEPTION"] }]]).bare).toEqual([
      kitchen,
      bath,
    ]);
    expect(said([["بورسلين أرضيات الشقة كلها", { measure: "UNIT_AREA" }]]).bare).toEqual([]);
  });
  it("what goes under a floor or covers it doesn't finish it", () => {
    const under: Asked[] = [
      ["لياسة أسفل أرضيات الحمام الرئيسي", { measure: "FLOOR_AREA", names: [bath] }],
      ["عزل أرضيات الحمام الرئيسي", { measure: "WATERPROOFING", names: [bath] }],
      ["كرتون لحماية بورسلين أرضيات الحمام الرئيسي", { measure: "FLOOR_AREA", names: [bath] }],
    ];
    expect(said([[FLOORS, floorsOfBoth], ...under]).bare).toEqual([bath]);
    expect(said(under).bare).toEqual([]); // no floors are priced here at all
  });
});
