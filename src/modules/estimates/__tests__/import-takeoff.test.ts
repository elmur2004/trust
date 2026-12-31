import { describe, expect, it } from "vitest";
import { arabicRoomName } from "../import/room-names";
import { parseTakeoff, type FileSheet } from "../import/takeoff-parse";
import { measureRoom, sheetQty, type SheetRow } from "../takeoff";

/** A row by its column letters, as one reads it in Excel. */
const row = (cells: Record<string, string>): string[] => {
  const out: string[] = [];
  for (const [letters, text] of Object.entries(cells)) {
    const col = [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    out[col] = text;
  }
  return Array.from({ length: out.length }, (_, i) => out[i] ?? "");
};
const tab = (name: string, ...rows: (Record<string, string> | null)[]) => ({
  name,
  rows: rows.map((r) => (r ? row(r) : [])),
});
const total = (s: FileSheet) => sheetQty(s.rows as SheetRow[], s.unitCode).toString();
const totals = (sheets: FileSheet[]) => Object.fromEntries(sheets.map((s) => [s.nameAr, `${total(s)} ${s.unitCode}`]));

const WALLS = {
  A: "م",
  B: "الفراغ المعماري",
  D: "بيان الاعمال",
  E: "الطول",
  F: "ارتفاع",
  G: "عدد",
  H: "الاضافه",
  I: "الخصم",
  J: "الاجمالي  الحوائط",
  L: "الاسقف",
};
/** A wall and what is taken from it, as the office writes them: the product stands under "added" or "taken away". */
const wall = (label: string, w: string, h: string, sum: string, more: Record<string, string> = {}) => ({
  D: label,
  E: w,
  F: h,
  G: "1",
  H: sum,
  I: "0",
  ...more,
});
const hole = (label: string, w: string, h: string, sum: string, n = "1") => ({
  D: label,
  E: w,
  F: h,
  G: n,
  H: "0",
  I: sum,
});
/** The total of a room: its walls, and its ceiling. */
const end = (walls: string, ceiling: string, label = "الاجمالي") => ({ D: label, H: walls, J: walls, L: ceiling });
/** A flat of two rooms, as one table. */
const flat = (heading?: string) => [
  ...(heading ? [{ A: heading }] : []),
  WALLS,
  wall("حوائط", "20", "3", "60", { B: "ريسبشن" }),
  end("60", "24"),
  wall("حوائط", "10", "3", "30", { B: "مطبخ" }),
  end("30", "6"),
];

describe("rooms measured wall by wall", () => {
  const plaster = tab(
    "محارة ",
    { A: "حصر بند المحارة الداخلي شقة م/ فلان" },
    WALLS,
    wall("حصر بياض الحوائط", "20", "3", "60", { A: "1", B: "Master Bedroom", C: "+" }),
    hole("خصم باب غرفه", "0.9", "2.2", "1.98"),
    hole("خصم ش1", "2", "1.5", "3"),
    { D: "الاجمالي", H: "60", I: "4.98", J: "55.02", L: "24.5" },
    null,
    wall("حصر بياض الحوائط", "10", "3", "30", { A: "2", B: "balacony  living", C: "+" }),
    wall("حصر بياض الكوبسته", "4", "1.1", "4.4"),
    hole("خصم فتحه ريسبشن", "2", "2.5", "5"),
    // one hole is missing from the sum the office typed
    { D: "الاجمالي", H: "34.4", I: "0", J: "34.4", L: "6" },
    { B: "الاجماليات", I: "89.42", L: "30.5" },
    { B: "سعر المتر", I: "125" },
  );
  const { rooms, sheets, checks } = parseTakeoff([plaster]);

  it("each becomes a room: the way around it, its height, its ceiling, its own openings, and what a parapet adds", () => {
    expect(sheets).toEqual([]);
    expect(rooms).toEqual([
      {
        nameAr: "غرفة الماستر",
        level: null,
        kind: "BEDROOM",
        length: null,
        width: null,
        height: "3",
        floorArea: "24.5",
        perimeter: "20",
        wallExtra: "0",
        openings: [
          { kind: "DOOR", count: 1, width: "0.9", height: "2.2" },
          { kind: "WINDOW", count: 1, width: "2", height: "1.5" },
        ],
      },
      expect.objectContaining({
        nameAr: "بلكونة المعيشة",
        kind: "BALCONY",
        floorArea: "6",
        perimeter: "10",
        wallExtra: "4.4",
        // a gap with neither door nor window: counted among neither
        openings: [{ kind: "OPENING", count: 1, width: "2", height: "2.5" }],
      }),
    ]);
    const measured = rooms.map((r) =>
      measureRoom(
        {
          ...r,
          count: 1,
          floors: 1,
          tileHeight: null,
          ceilingDrop: "0",
          doorCount: 0,
          doorWidth: "0",
          doorHeight: "0",
          windowCount: 0,
          windowWidth: "0",
          windowHeight: "0",
          lightPoints: 0,
          socketPoints: 0,
          waterPoints: 0,
          acUnits: 0,
          waterproofHeight: null,
        },
        "0",
      ).WALL_AREA.toString(),
    );
    expect(measured).toEqual(["55.02", "29.4"]);
  });
  it("a total that leaves an opening out is reported, not copied", () => {
    expect(checks).toEqual([{ tab: "محارة", what: "بلكونة المعيشة", file: "34.4", ours: "29.4", taken: "OURS" }]);
  });
  it("the same rooms in the next trade's tab come once; measured otherwise they are that trade's sheets", () => {
    const again = parseTakeoff([plaster, { ...plaster, name: "نقاشة" }]);
    expect([again.rooms.length, again.sheets, again.skipped, again.repeated]).toEqual([2, [], [], ["نقاشة"]]);
    const other = {
      name: "نقاشة",
      rows: plaster.rows.map((r) => r.map((c) => (c === "20" ? "21" : c === "60" ? "63" : c))),
    };
    const both = parseTakeoff([plaster, other]);
    expect(both.rooms).toHaveLength(2);
    expect(both.rooms[0]!.perimeter).toBe("20");
    // 63 − 4.98 + 29.4, and the ceilings
    expect(totals(both.sheets)).toEqual({ "نقاشة — حوائط": "87.42 m2", "نقاشة — أسقف": "30.5 m2" });
  });
  it("a room of many short walls is a sheet; its total may stand in the column of the ceilings", () => {
    const head = {
      A: "الفراغ",
      B: "م",
      C: "بيان",
      D: "عدد",
      E: "عرض",
      F: "ارتفاع",
      G: "جملة",
      H: "خصم",
      I: "صافي حوائط",
      J: "صافي اسقف",
    };
    const segment = (n: string, w: string, sum: string, place = "") => ({
      A: place,
      B: n,
      D: "1",
      E: w,
      F: "3",
      G: sum,
    });
    const { rooms, sheets, checks } = parseTakeoff([
      tab(
        "فيلا 1",
        head,
        segment("1", "2", "6", "ريسبشن"),
        segment("2", "5", "15"),
        segment("3", "0.5", "1.5"),
        { B: "الاجمالي", J: "22.5" },
        null,
        segment("1", "4", "12", "مطبخ"),
        segment("2", "4.5", "13.5"),
        { B: "الاجمالي", J: "25.5" },
        { H: "الخصم", J: "الحوائط" },
        { A: "الاجمــــــاليات", H: "0", J: "48" },
        { A: "سعر المتر", J: "90" },
      ),
    ]);
    expect([rooms, checks]).toEqual([[], []]);
    expect(totals(sheets)).toEqual({ "فيلا 1": "48 m2" });
    expect(sheets[0]!.rows[0]).toMatchObject({ place: "ريسبشن", length: "2", width: "3", count: "1", deduct: false });
  });
});

describe("rooms: floors, flats and what the office leaves unfinished", () => {
  const seen = (f: ReturnType<typeof parseTakeoff>) => f.rooms.map((r) => [r.level, r.nameAr, r.floorArea]);

  it("reading goes on past the total of a floor, and stops at the money", () => {
    const { rooms, checks } = parseTakeoff([
      tab(
        "محارة",
        WALLS,
        { B: "الدور الاول" },
        ...flat().slice(1),
        { B: "اجمالي الدور الاول", J: "90", L: "30" },
        { B: "الدور الثاني" },
        wall("حوائط", "18", "3", "54", { B: "ريسبشن" }),
        end("54", "20"),
        { B: "الاجماليات", J: "144", L: "50" },
        { B: "سعر المتر", J: "125" },
        wall("يوميات سوك", "4", "3", "12", { B: "العمال" }),
      ),
    ]);
    expect([rooms.length, checks]).toEqual([3, []]);
    expect(rooms.map((r) => [r.level, r.nameAr])).toEqual([
      ["الدور الاول", "ريسبشن"],
      ["الدور الاول", "مطبخ"],
      ["الدور الثاني", "ريسبشن"],
    ]);
  });
  it("floors and flats of the same sizes are each counted", () => {
    const floors = parseTakeoff([tab("محارة", ...flat("الطابق الاول"), null, ...flat("الطابق الثاني"))]);
    expect([seen(floors), floors.repeated]).toEqual([
      [
        ["الطابق الاول", "ريسبشن", "24"],
        ["الطابق الاول", "مطبخ", "6"],
        ["الطابق الثاني", "ريسبشن", "24"],
        ["الطابق الثاني", "مطبخ", "6"],
      ],
      [],
    ]);
    // nothing says what the second table is: under the first it is more of the building, not the same again
    expect(parseTakeoff([tab("محارة", ...flat(), null, ...flat())]).rooms).toHaveLength(4);
    const villas = parseTakeoff([tab("فيلا 1", ...flat()), tab("فيلا 2", ...flat())]);
    expect([seen(villas).map((r) => r[0]), villas.skipped]).toEqual([["فيلا 1", "فيلا 1", "فيلا 2", "فيلا 2"], []]);
    // one flat needs no such name on its rooms
    expect(seen(parseTakeoff([tab("شقة 12", ...flat())]))[0]![0]).toBeNull();
  });
  it("the same rooms under another trade's title are said to be read once", () => {
    const f = parseTakeoff([tab("تشطيبات", ...flat("حصر المحارة"), null, ...flat("حصر النقاشة"))]);
    expect([f.rooms.length, f.repeated]).toEqual([2, ["تشطيبات"]]);
  });
  it("a row numbered 0 is nothing, and a parapet is kept in three decimals", () => {
    const { rooms, checks } = parseTakeoff([
      tab(
        "محارة",
        WALLS,
        wall("حوائط", "20", "3", "60", { B: "بلكونة" }),
        hole("خصم شباك", "2", "1.5", "0", "0"),
        { ...wall("دروة", "4", "1", "0"), G: "0" },
        wall("كوبسته", "4.35", "1.15", "5.0025"),
        end("65.0025", "24"),
      ),
    ]);
    expect(checks).toEqual([]);
    expect(rooms[0]).toMatchObject({ perimeter: "20", wallExtra: "5.003", openings: [] });
  });
  it("ceilings written on their rows are not written over by the total of two rooms", () => {
    const two = parseTakeoff([
      tab(
        "محارة",
        WALLS,
        wall("حوائط", "20", "3", "60", { B: "ريسبشن", L: "10" }),
        wall("حوائط", "10", "3", "30", { B: "مطبخ", L: "12" }),
        end("90", "23"),
      ),
    ]);
    expect(two.rooms.map((r) => r.floorArea)).toEqual(["10", "12"]);
    expect(two.checks).toEqual([{ tab: "محارة", what: "ريسبشن — أسقف", file: "23", ours: "22", taken: "OURS" }]);
    const sized = parseTakeoff([
      tab("محارة", WALLS, wall("حوائط", "18", "3", "54", { B: "ريسبشن" }), { D: "سقف", E: "5", F: "4" }, end("54", "")),
    ]);
    expect(sized.rooms[0]!.floorArea).toBe("20");
  });
});

describe("façades: what is added and what is taken away has a sign", () => {
  const head = {
    D: "الفراغ المعماري",
    F: "بيان الاعمال",
    G: "العرض",
    H: "ارتفاع",
    I: "عدد",
    J: "الاضافه",
    K: "الخصم",
    L: "اجمالي الحوائط بعد الخصم",
    N: "الملاحظات",
  };
  const line = (sign: string, label: string, w: string, h: string, n: string, sum: string, place = "") => ({
    D: place,
    E: sign,
    F: label,
    G: w,
    H: h,
    I: n,
    ...(sign === "-" ? { J: "0", K: sum } : { J: sum, K: "0" }),
  });
  it("one sheet, each row under its façade, and the total of a façade in two parts covers both", () => {
    const { sheets, checks } = parseTakeoff([
      tab(
        "الواجهات",
        head,
        line("+", "باكية 1", "4", "9", "2", "72", "الواجهه الرئيسيه"),
        line("-", "خصم فتحة شباك", "1.2", "1.5", "2", "3.6"),
        { D: "اجمال بياض الواجهه الاماميه", J: "72", K: "3.6", L: "68.4" },
        line("+", "الباكيه اليمنى", "3", "9", "1", "27", "الواجهه الجانبيه"),
        line("+", "سقف البلكونة", "2", "1", "1", "2", "الجزء المتبقي"),
        { D: "اجمالي", J: "29", K: "0", L: "29" },
      ),
    ]);
    expect(checks).toEqual([]);
    expect(totals(sheets)).toEqual({ الواجهات: "97.4 m2" });
    expect(sheets[0]!.rows.map((r) => [r.place, r.deduct])).toEqual([
      ["الواجهه الرئيسيه", false],
      ["الواجهه الرئيسيه", true],
      ["الواجهه الجانبيه", false],
      ["الجزء المتبقي", false],
    ]);
  });
});

describe("plain lists", () => {
  it("square metres, running metres and pieces by the sizes a list has", () => {
    const { sheets, checks } = parseTakeoff([
      tab(
        "نحاتة",
        { B: "م", C: "بيان", D: "طول", E: "ارتفاع", F: "عدد", G: "اجمالي حوائط" },
        { B: "1", C: "حائط المطبخ", D: "1.5", E: "2.8", F: "1", G: "4.2" },
        { B: "2", C: "حائط الطرقة", D: "0.1", E: "2.8", F: "2", G: "0.56" },
        // the total stands under another column
        { A: "اجمالي نحاتة طوب", D: "4.76" },
        { A: "تكلفة المتر", D: "80" },
      ),
      tab(
        "التكييف",
        { I: "المكان", J: "طول", K: "عدد", L: "اجمالي", M: "ملاحظات" },
        { I: "kidsroom", J: "11", K: "1", L: "11" },
        { I: "living room", J: "8.5", K: "2", L: "17" },
        { I: "اجمالي", L: "28" },
      ),
      tab(
        "كهرباء",
        { A: "م", B: "بيان", C: "ريسبشن", D: "اجمالى", E: "اجمالى السعر" },
        { A: "1", B: "مخرج انارة", C: "160", D: "4", E: "640" },
        { A: "2", B: "مخرج شفاط", C: "160" },
        { A: "3", B: "بريزة عادية", C: "160", D: "20", E: "3200" },
        { B: "اجمالى", E: "3840" },
      ),
    ]);
    expect(checks).toEqual([]);
    expect(totals(sheets)).toEqual({ نحاتة: "4.76 m2", التكييف: "28 lm", كهرباء: "24 pcs" });
    expect(sheets[1]!.rows[0]).toMatchObject({ place: "غرفة الأطفال", length: "11", count: "1" });
    expect(sheets[2]!.rows.map((r) => [r.label, r.count])).toEqual([
      ["مخرج انارة", "4"],
      ["بريزة عادية", "20"],
    ]);
  });
  it("the total written beside the sizes counts: a number kept in its formula, or a figure typed over them", () => {
    const { sheets, checks } = parseTakeoff([
      tab(
        "ابواب",
        { G: "م", H: "مكان", I: "عرض", J: "ارتفاع", K: "اجمالي" },
        { G: "1", H: "باب الشقة", I: "1", J: "2.2", K: "2.2" },
        // both faces of a door: ×2 is only in the formula
        { G: "2", H: "باب حمام", I: "0.8", J: "2.2", K: "3.52" },
        { G: "3", H: "حوض", I: "1", J: "0.6", K: "3.1" },
      ),
    ]);
    expect(sheets[0]!.rows.map((r) => [r.count, r.length, r.width])).toEqual([
      [null, "1", "2.2"],
      ["2", "0.8", "2.2"],
      [null, "3.1", null],
    ]);
    expect(total(sheets[0]!)).toBe("8.82");
    // the figure typed over its sizes is taken, and said
    expect(checks).toEqual([{ tab: "ابواب", what: "ابواب", places: ["حوض"], file: "3.1", ours: "0.6", taken: "FILE" }]);
  });
  it("a list of the doors counts them too, without the apartment's own", () => {
    const H = { G: "م", H: "مكان", I: "عرض", J: "ارتفاع", K: "اجمالي" };
    const door = (name: string, more = {}) => ({ G: "1", H: name, I: "0.9", J: "2.2", K: "1.98", ...more });
    const list = [H, door("باب شقه"), door("باب حمام رئيسي"), door("باب غرفه ماستر"), door("باب غرفه ماستر")];
    const { sheets } = parseTakeoff([tab("خشب ابواب", ...list)]);
    expect(totals(sheets)).toEqual({ "خشب ابواب": "7.92 m2", "خشب ابواب — عدد الأبواب الداخلية": "3 pcs" });
    expect(sheets[1]!.rows.map((r) => [r.place, r.count])).toEqual([
      ["باب حمام رئيسي", "1"],
      ["باب غرفه ماستر", "1"],
      ["باب غرفه ماستر", "1"],
    ]);
    // something else in the list, or something done to the doors or laid under them: not a list of doors
    const names = (name: string, ...rows: Record<string, string>[]) =>
      parseTakeoff([tab(name, H, ...rows)]).sheets.map((s) => s.nameAr);
    expect(names("خشب ابواب", door("باب حمام"), door("مكتبة الريسبشن"))).toEqual(["خشب ابواب"]);
    expect(names("دهان ابواب", door("باب حمام"), door("باب مطبخ"))).toEqual(["دهان ابواب"]);
    expect(names("رخام اعتاب ابواب", door("باب حمام"), door("باب مطبخ"))).toEqual(["رخام اعتاب ابواب"]);
  });
  it("doors that are only counted: as many as the file says, and again without the apartment's own", () => {
    const H = { A: "م", B: "بيان", D: "اجمالى" };
    const rows = [
      { A: "1", B: "باب غرفة", D: "3" },
      { A: "2", B: "باب حمام", D: "2" },
    ];
    expect(totals(parseTakeoff([tab("ابواب", H, ...rows, { A: "3", B: "باب الشقة", D: "1" })]).sheets)).toEqual({
      ابواب: "6 pcs",
      "ابواب — عدد الأبواب الداخلية": "5 pcs",
    });
    expect(totals(parseTakeoff([tab("ابواب", H, ...rows)]).sheets)).toEqual({ ابواب: "5 pcs" });
  });
  const L = { B: "بيان", C: "طول", D: "ارتفاع", E: "عدد", F: "اجمالي" };
  it("what a list takes away: written with a minus, or by its words alone", () => {
    const rows = [
      { B: "حائط 1", C: "20", D: "3", E: "1", F: "60" },
      { B: "خصم باب", C: "0.9", D: "2.2", E: "1", F: "-1.98" },
    ];
    const signed = parseTakeoff([tab("دهانات", L, ...rows, { B: "الاجمالي", F: "58.02" })]);
    expect([totals(signed.sheets), signed.checks]).toEqual([{ دهانات: "58.02 m2" }, []]);
    expect(signed.sheets[0]!.rows[1]).toMatchObject({ deduct: true, count: "1", length: "0.9", width: "2.2" });
    const bare = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "F"));
    expect(totals(parseTakeoff([tab("دهانات", bare(L), ...rows.map(bare))]).sheets)).toEqual({ دهانات: "58.02 m2" });
  });
  it("a row numbered 0 in a list is nothing", () => {
    const bare = { B: "بيان", C: "طول", D: "ارتفاع", E: "عدد" };
    const { sheets } = parseTakeoff([
      tab("دهانات", bare, { B: "حائط", C: "20", D: "3", E: "1" }, { B: "اتلغى", C: "9", D: "3", E: "0" }),
    ]);
    expect(totals(sheets)).toEqual({ دهانات: "60 m2" });
  });
  it("a total without a word, rounded by hand, is not one more row", () => {
    const { sheets, checks } = parseTakeoff([
      tab(
        "صبة",
        { B: "المكان", D: "المساحه" },
        { B: "الصالة", D: "52" },
        { B: "الطرقة", D: "11.5" },
        { B: "المطبخ", D: "20.7" },
        { D: "84" },
      ),
    ]);
    expect(totals(sheets)).toEqual({ صبة: "84.2 m2" });
    expect(checks).toEqual([{ tab: "صبة", what: "صبة", file: "84", ours: "84.2", taken: "OURS" }]);
  });
  it("a figure under the total that is no floor's is left out, and said; the money under it is not", () => {
    const { sheets, left } = parseTakeoff([
      tab(
        "بلاط",
        { B: "المكان", D: "المساحه", E: "العدد", F: "الاجمالي", G: "سعر المتر" },
        { B: "الصالة", D: "52", E: "2", F: "104", G: "110" },
        { B: "الاجمالي", D: "52", F: "104" },
        { B: "وزر", D: "224.76", E: "1", F: "224.76", G: "30" },
        { B: "اجمالي التكلفة", F: "18182.8" },
        { B: "الواصل من الدفعات", F: "9000" },
        { B: "شيكارة اسمنت", F: "12" },
      ),
    ]);
    expect(totals(sheets)).toEqual({ بلاط: "104 m2" });
    expect(left).toEqual([{ tab: "بلاط", what: "وزر", file: "224.76" }]);
  });
  it("floors one under the other in a list, each with its total", () => {
    const stairs = { B: "بيان", C: "طول", D: "عرض", E: "عدد", F: "مساحة" };
    const { sheets, checks } = parseTakeoff([
      tab(
        "رخام",
        stairs,
        { B: "الدور الاول" },
        { B: "سلم", C: "4", D: "2", E: "1", F: "8" },
        { B: "اجمالي الدور الاول", F: "8" },
        { B: "الدور الثاني" },
        { B: "سلم", C: "5", D: "3", E: "1", F: "15" },
        { B: "اجمالي الدور الثاني", F: "16" },
        { B: "الاجمالي", F: "23" },
        { B: "سعر المتر", F: "4500" },
        { B: "قص رخام", C: "3", D: "1", E: "1", F: "3" },
      ),
    ]);
    expect(totals(sheets)).toEqual({ رخام: "23 m2" });
    expect(checks).toEqual([{ tab: "رخام", what: "الدور الثاني", file: "16", ours: "15", taken: "OURS" }]);
    // areas alone: below a total only another floor goes on, never the account of it
    const areas = (...rows: Record<string, string>[]) =>
      totals(parseTakeoff([tab("صبة", { B: "المكان", D: "المساحه" }, ...rows)]).sheets);
    const first = [
      { B: "ريسبشن", D: "40" },
      { B: "مطبخ", D: "12" },
    ];
    expect(areas(...first, { B: "الاجمالي", D: "52" }, { B: "شيكارة اسمنت", D: "300" })).toEqual({ صبة: "52 m2" });
    expect(areas(...first, { B: "الاجمالي", D: "52" }, { B: "الدور الثاني" }, { B: "ريسبشن", D: "38" })).toEqual({
      صبة: "90 m2",
    });
  });
  it("a row the list itself does not add up is left out, and a deduction in a column of its own is a row", () => {
    const { sheets, checks } = parseTakeoff([
      tab(
        "مباني",
        {
          I: "بيان",
          J: "عدد",
          K: "طول",
          L: "ارتفاع",
          M: "الاضافه",
          N: "خصم -(ابواب)",
          R: "مساحه الخصم",
          T: "الصافي",
          U: "اجمالي الطوب",
        },
        { I: "حائط جديد", J: "1", K: "3.5", L: "3", M: "10.5", N: "0", R: "0", T: "10.5", U: "55" },
        { H: "خصم", I: "خصم فتحة باب", J: "1", K: "0.8", L: "2", M: "1.6", R: "1.6" },
        { I: "حائط العمود", J: "1", K: "3", L: "3", M: "9", N: "جزء من العمود", R: "0.5", T: "8.5", U: "55" },
        // the sum without a word beside it
        { T: "19", U: "55" },
        { I: "عدد الطوب", T: "1045" },
      ),
    ]);
    expect(checks).toEqual([]);
    expect(total(sheets[0]!)).toBe("19");
    expect(sheets[0]!.rows.map((r) => [r.label, r.deduct])).toEqual([
      ["حائط جديد", false],
      ["حائط العمود", false],
      ["جزء من العمود", true],
    ]);
  });
  it("reports a list whose total leaves rows out", () => {
    const { checks } = parseTakeoff([
      tab(
        "رخام",
        { B: "بيان", C: "طول", D: "عرض", E: "عدد", F: "مساحة", G: "سعر", H: "التكلفة" },
        { B: "باب الشقة", C: "1", D: "0.3", E: "1", F: "0.3", G: "4500", H: "1350" },
        { B: "باب البلكونة", C: "2", D: "0.3", E: "1", F: "0.6", G: "4500", H: "2700" },
        { B: "اجمالي", F: "0.3", H: "4050" },
      ),
    ]);
    expect(checks).toEqual([{ tab: "رخام", what: "رخام", file: "0.3", ours: "0.9", taken: "OURS" }]);
  });
  it("each kind of cornice is a sheet of its own, going on over the façades", () => {
    const head = {
      BM: "المكان",
      BP: "نوع الكورنيشه",
      BS: "الوحده",
      BV: "العدد",
      BY: "الطول",
      CB: "الاجمالي",
      CE: "السعر",
      CI: "اجمالي التكلفه",
    };
    const { sheets } = parseTakeoff([
      tab(
        "حجر",
        { BL: "الواجهه الرئيسيه", ...head },
        {
          BM: "الدور الثاني",
          BP: "كورنيشه ارتفاع 90 سم",
          BS: "م ط",
          BV: "1",
          BY: "5",
          CB: "5",
          CE: "2020",
          CI: "10100",
        },
        { BM: "السطح", BP: "حليه 10 سم", BS: "م ط", BV: "2", BY: "3", CB: "6", CE: "220", CI: "1320" },
        { BM: "الاجمالي", CI: "11420" },
        { BL: "الواجهه الجانبيه", ...head },
        { BM: "السطح", BP: "كورنيشه  ارتفاع90 سم", BS: "م ط", BV: "1", BY: "4", CB: "4", CE: "2020", CI: "8080" },
      ),
    ]);
    expect(totals(sheets)).toEqual({ "حجر — كورنيشه ارتفاع 90 سم": "9 lm", "حجر — حليه 10 سم": "6 lm" });
    expect(sheets[0]!.rows.map((r) => r.place)).toEqual([
      "الواجهه الرئيسيه · الدور الثاني",
      "الواجهه الجانبيه · السطح",
    ]);
  });
});

describe("one column of figures for each kind", () => {
  it("boards and lights by room and by floor: a sheet for each kind over all the floors", () => {
    const names = { A: "م", B: "الفراغ المعماري", D: "ابيض مربع", G: "بيت النور", J: "الاسبوتات", M: "كورنيشة" };
    const sizes = {
      D: "طول",
      E: "عرض",
      F: "الأجمالي",
      G: "طول",
      H: "عدد",
      I: "اجمالي",
      J: "طول",
      K: "عدد",
      L: "اجمالي",
      M: "طول",
      N: "عدد",
      O: "اجمالي",
    };
    const { sheets, rooms, checks } = parseTakeoff([
      tab(
        "Sheet1",
        { A: "حصر جبس" },
        { A: "اولا الدور الارضي" },
        names,
        sizes,
        { A: "1", B: "مكتب", D: "13.9", E: "1", F: "13.9", G: "0", H: "0", I: "0", J: "1", K: "8", L: "8", O: "0" },
        {
          A: "2",
          B: "ريسبشن",
          D: "1",
          E: "39.58",
          F: "43.13",
          G: "2",
          H: "3",
          I: "6",
          J: "1",
          K: "15",
          L: "15",
          O: "0",
        },
        null,
        { A: "ثانيا الدور الاول" },
        names,
        sizes,
        { A: "1", B: "غرفه الماستر", D: "17", E: "1", F: "17", G: "4.75", H: "1", I: "4.75", K: "4", L: "4", O: "0" },
        { G: "11", H: "1", I: "11" },
        { A: "اجمالى الكمية", F: "74.03", I: "20", L: "27", O: "0" },
      ),
    ]);
    expect(rooms).toEqual([]);
    expect(totals(sheets)).toEqual({ "ابيض مربع": "74.03 m2", "بيت النور": "21.75 lm", الاسبوتات: "27 pcs" });
    // the figure typed over the sizes is the one that counts
    expect(sheets[0]!.rows[1]).toMatchObject({ place: "الدور الارضي · ريسبشن", length: "43.13", width: null });
    expect(sheets[1]!.rows.at(-1)).toMatchObject({ place: "الدور الاول · غرفه الماستر", length: "11" });
    expect(checks).toEqual([
      { tab: "Sheet1", what: "ابيض مربع", places: ["ريسبشن"], file: "43.13", ours: "39.58", taken: "FILE" },
      { tab: "Sheet1", what: "بيت النور", file: "20", ours: "21.75", taken: "OURS" },
    ]);
  });
  it("tiles by room: floors, walls, edges and skirting; the same words again are prices", () => {
    const { sheets } = parseTakeoff([
      tab(
        "بلاط",
        { A: "م", C: "عدد الامتار", G: "ملاحظات", H: "سعر المتر بالجنية" },
        { B: "المكان", C: "ارضيات", D: "حوائط", E: "شطف", F: "وزر", H: "ارضيات", I: "حوائط", J: "شطف", K: "وزر" },
        { A: "1", B: "مطبخ", C: "14.4", D: "33.2", E: "3", F: "0", H: "140", I: "140", K: "40" },
        { A: "2", B: "غرفة", C: "15.5", D: "0", E: "0", F: "14.8", H: "120", I: "140", K: "40" },
        { B: "الاجمــــالي", C: "29.9", D: "33.2", E: "3", F: "14.8", H: "260", I: "280", K: "80" },
      ),
    ]);
    expect(totals(sheets)).toEqual({
      "بلاط — أرضيات": "29.9 m2",
      "بلاط — حوائط": "33.2 m2",
      "بلاط — شطف": "3 lm",
      "بلاط — وزر": "14.8 lm",
    });
  });
});

describe("what is left out", () => {
  it("hidden tabs, price analyses, purchases, payments and labour days", () => {
    const list = [
      { A: "بيان", B: "طول", C: "عدد", D: "اجمالي" },
      { A: "حلق", B: "2", C: "1", D: "2" },
    ];
    const { sheets, rooms, skipped } = parseTakeoff([
      { ...tab("مشروع تاني", ...list), hidden: true },
      tab(
        "محارة",
        { AA: "البند", AD: "الوحدة", AE: "النسبة", AF: "الهالك", AG: "الفئة", AH: "الإجمالي" },
        { AA: "طوب", AD: "1000 طوبة", AE: "0.055", AF: "1.05", AG: "1900", AH: "109.7" },
      ),
      tab(
        "مون",
        { Q: "البيان", R: "الوحدة", S: "كمية", T: "سعر", U: "اجمالي" },
        { Q: "رمل", R: "م3", S: "42", T: "600", U: "25200" },
      ),
      tab("دفعات", { G: "مبلغ", H: "تاريخ" }, { G: "5000", H: "2026-01-05" }),
      tab(
        "يوميات",
        { BN: "حصر يوميات المحارة" },
        { BN: "بيان الاعمال", BO: "العدد", BP: "الاجمالي" },
        { BN: "سوك", BO: "4", BP: "4" },
      ),
    ]);
    expect([sheets, rooms]).toEqual([[], []]);
    expect(skipped.map((s) => [s.tab, s.hidden])).toEqual([
      ["مشروع تاني", true],
      ["محارة", false],
      ["مون", false],
      ["دفعات", false],
      ["يوميات", false],
    ]);
  });
  it("a register of bills: it has suppliers, dates and money, however much it looks like a count", () => {
    const head = { A: "م", B: "المورد", C: "نوع المستند", D: "التاريخ", E: "البيان", F: "الصافي" };
    const { sheets } = parseTakeoff([
      tab("مستندات", head, { A: "1", B: "مورد السيراميك", C: "فاتورة", D: "2026-04-22", E: "بورسلين", F: "9810.5" }),
      tab(
        "حسابات",
        { A: "م", B: "البيان", C: "نوع", D: "الصافي (ج)" },
        { A: "1", B: "بورسلين", C: "فاتورة", D: "9810.5" },
      ),
    ]);
    expect(sheets).toEqual([]);
  });
  it("a sheet is named by what it measures, not by whose apartment it is", () => {
    const list = [
      { B: "المكان", C: "الطول", D: "الارتفاع", E: "الاجمالي" },
      { B: "الريسبشن", C: "4", D: "2.8", E: "11.2" },
    ];
    const { sheets } = parseTakeoff([
      tab("1", { B: "حصر ورق الحائط في شقة م/ فلان الفلاني" }, ...list),
      tab("2", { B: "حصر أعمال الدهانات لشقة 12" }, ...list),
    ]);
    expect(totals(sheets)).toEqual({ "ورق الحائط": "11.2 m2", الدهانات: "11.2 m2" });
  });
  it("two tables of the same figures side by side are read once", () => {
    const head = (a: string, b: string) => ({ [a]: "المكان", [b]: "المساحه" });
    const { sheets, repeated } = parseTakeoff([
      tab(
        "حجر",
        { ...head("A", "D"), ...head("W", "Z") },
        { A: "الامامية", D: "263.25", W: "الأمامية", Z: "263.25" },
        { A: "اليسار", D: "242.5", W: "اليسار", Z: "242.5" },
      ),
    ]);
    expect(totals(sheets)).toEqual({ حجر: "505.75 m2" });
    expect(repeated).toEqual(["حجر"]);
  });
  it("so are kinds of cornice, while the same list under another floor is that floor's", () => {
    const head = (a: string, b: string, c: string, d: string, e: string) => ({
      [a]: "المكان",
      [b]: "نوع الكورنيشه",
      [c]: "العدد",
      [d]: "الطول",
      [e]: "الاجمالي",
    });
    const stone = (a: string, b: string, c: string, d: string, e: string) => [
      { [a]: "الامامية", [b]: "كورنيشه", [c]: "1", [d]: "5", [e]: "5" },
      { [a]: "الجانبية", [b]: "كورنيشه", [c]: "2", [d]: "3", [e]: "6" },
    ];
    const [left, right] = [stone("A", "B", "C", "D", "E"), stone("W", "X", "Y", "Z", "AA")];
    const twice = parseTakeoff([
      tab(
        "حجر",
        { ...head("A", "B", "C", "D", "E"), ...head("W", "X", "Y", "Z", "AA") },
        { ...left[0], ...right[0] },
        { ...left[1], ...right[1] },
      ),
    ]);
    expect([totals(twice.sheets), twice.repeated]).toEqual([{ "حجر — كورنيشه": "11 lm" }, ["حجر"]]);
    const floors = parseTakeoff([
      tab(
        "حجر",
        { A: "الدور الاول" },
        head("A", "B", "C", "D", "E"),
        ...left,
        null,
        { A: "الدور الثاني" },
        head("A", "B", "C", "D", "E"),
        ...left,
      ),
    ]);
    expect([totals(floors.sheets), floors.repeated]).toEqual([{ "حجر — كورنيشه": "22 lm" }, []]);
  });
});

describe("rooms named in English on the drawing", () => {
  it.each([
    ["Master Bedroom", "غرفة الماستر"],
    ["master toilt", "حمام الماستر"],
    ["main toilt", "الحمام الرئيسي"],
    ["kidsroom", "غرفة الأطفال"],
    ["Kids Bedroom 2", "غرفة الأطفال 2"],
    ["living", "غرفة المعيشة"],
    ["living room", "غرفة المعيشة"],
    ["balacony living", "بلكونة المعيشة"],
    ["balacony  kids room", "بلكونة الأطفال"],
    ["kichen", "المطبخ"],
    ["lobby", "اللوبي"],
    ["reception", "الريسبشن"],
    ["bedroom", "غرفة نوم"],
    ["Guest bathroom", "حمام الضيوف"],
    // not understood, or Arabic already: as written
    ["Majlis", "Majlis"],
    ["Master suite", "Master suite"],
    ["حمام الضيوف", "حمام الضيوف"],
  ])("%s → %s", (name, arabic) => expect(arabicRoomName(name)).toBe(arabic));
});
