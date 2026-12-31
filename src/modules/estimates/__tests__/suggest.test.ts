/** What the words of rooms and items say: kinds, rooms by name, and where a line's quantity comes from. */
import { describe, expect, it } from "vitest";
import { normalizeArabic } from "@/lib/arabic";
import { kindOfName, placesIn, roomKey, type NamedRoom } from "../room-words";
import { suggestRule, suggestRules, suggestSheets, type LinkableLine, type LinkableSheet } from "../suggest";

describe("the kind a room's name says", () => {
  it.each([
    ["حمام الضيوف", "BATHROOM"],
    ["دورة مياه", "BATHROOM"],
    ["Master Bath", "BATHROOM"],
    ["guest W.C", "BATHROOM"],
    ["Kitchen + مطبخ", "KITCHEN"],
    ["غرفة ملابس", "BEDROOM"],
    ["Dressing", "BEDROOM"],
    ["Bed room 2", "BEDROOM"],
    ["غرفة المعيشة", "BEDROOM"], // finished like the bedrooms: parquet, skirting, its own door
    ["ليفنج", "BEDROOM"],
    ["صالة السفرة", "RECEPTION"],
    ["Lobby", "CORRIDOR"],
    ["مدخل الشقة", "CORRIDOR"],
    ["تراس الريسبشن", "BALCONY"],
    ["terrace 1", "BALCONY"],
    ["Home office", "OFFICE"],
    ["بئر السلم", "OTHER"],
    ["Bathtub store", "OTHER"], // whole words only
  ])("%s → %s", (name, kind) => expect(kindOfName(name)).toBe(kind));
});

describe("one room under several spellings", () => {
  it.each([
    ["الحمام الرئيسي", "حمام رئيسى"],
    ["حمام الماستر", "حمام غرفة الماستر"],
    ["غرفة نوم الأطفال", "غرفه اطفال"],
    ["المطبخ", "مطبخ"],
    ["بلكونة المعيشة", "البلكونه معيشة"],
    ["بلكونة المعيشة", "بلكونة ليفينج"],
    ["حمام الماستر", "Master Bath"],
    ["غرفة المعيشة", "Living room"],
    ["غرفة الأطفال", "Kids Bedroom"],
    ["الريسبشن", "Reception"],
    ["الريسيبشن", "رسيبشن"],
    ["صالة الاستقبال", "الريسبشن"],
    ["صالة السفرة", "Dining"],
    ["الطرقة", "ممر"],
    ["Corridor", "طرقة"],
    ["اللوبي", "Lobby"],
    ["المدخل", "مدخل الشقة"],
    ["Kitchen", "المطبخ"],
    ["أوضة", "غرفة"],
    ["أوضة نوم الأطفال", "غرفة الأطفال"],
    ["المكتب", "Office"],
    ["دورة مياه", "الحمام"],
    ["guest W.C", "حمام الضيوف"],
  ])("%s = %s", (a, b) => expect(roomKey(a)).toBe(roomKey(b)));
  it.each([
    ["حمام الماستر", "الحمام الرئيسي"],
    ["حمام الماستر", "غرفة الماستر"],
    ["غرفة نوم 1", "غرفة نوم 2"],
    ["بلكونة الريسبشن", "الريسبشن"],
    // nothing tells them but what they are called
    ["المدخل", "الطرقة"],
    ["الطرقة", "اللوبي"],
    ["المدخل الرئيسي", "الطرقة الرئيسية"],
    ["الحمام", "التواليت"],
    ["الريسبشن", "الصالة"],
    ["الصالة", "السفرة"],
    ["البلكونة", "التراس"],
  ])("%s ≠ %s", (a, b) => expect(roomKey(a)).not.toBe(roomKey(b)));
});

const flat: NamedRoom[] = [
  { nameAr: "الريسبشن", kind: "RECEPTION" },
  { nameAr: "غرفة الماستر", kind: "BEDROOM" },
  { nameAr: "غرفة الأطفال", kind: "BEDROOM" },
  { nameAr: "غرفة المعيشة", kind: "BEDROOM" },
  { nameAr: "حمام الماستر", kind: "BATHROOM" },
  { nameAr: "الحمام الرئيسي", kind: "BATHROOM" },
  { nameAr: "المطبخ", kind: "KITCHEN" },
  { nameAr: "بلكونة الريسبشن", kind: "BALCONY" },
];

describe("the rooms an item is meant for", () => {
  const said = (text: string, rooms?: NamedRoom[]) => {
    const { kinds, names } = placesIn(normalizeArabic(text), rooms);
    return [...kinds, ...names].join("+");
  };
  it.each([
    ["لزوم الحمامات والمطبخ", "BATHROOM+KITCHEN"],
    ["لزوم حمام غرفه الماستر", "حمام الماستر"],
    ["لزوم الغرف الاطفال و المعيشه", "غرفة الأطفال+غرفة المعيشة"],
    ["لزوم المطبخ وحمام الماستر", "KITCHEN+حمام الماستر"],
    ["لزوم حمام الرئيسي وغرفة الماستر", "الحمام الرئيسي+غرفة الماستر"],
    ["أرضية بلكونة الريسبشن", "بلكونة الريسبشن"],
    ["دهانات بلاستيك", ""],
  ])("%s → %s", (text, expected) => expect(said(text, flat)).toBe(expected));
  it("before there are rooms, the usual names are taken as they are written", () => {
    expect(said("لزوم حمام الماستر")).toBe("حمام الماستر");
    expect(said("لزوم حمام الضيوف والمطبخ")).toBe("KITCHEN+حمام الضيوف");
    expect(said("لزوم الحمام الرئيسي")).toBe("الحمام الرئيسي");
    expect(said("لزوم الريسبشن الرئيسي")).toBe("RECEPTION"); // one of a kind: its kind says it
  });
  it("one room under the two names offices give it: the guests' bathroom is the main one, the main bedroom the master's", () => {
    expect(said("لزوم حمام الضيوف", flat)).toBe("الحمام الرئيسي");
    expect(said("لزوم غرفة النوم الرئيسية", flat)).toBe("غرفة الماستر");
    const guests = flat.map((r) => (r.nameAr === "الحمام الرئيسي" ? { ...r, nameAr: "حمام الضيوف" } : r));
    expect(said("لزوم الحمام الرئيسي", guests)).toBe("حمام الضيوف");
  });
  it("a room the apartment doesn't have keeps its name: it is never measured from all the rooms of its kind", () => {
    expect(said("لزوم حمام الأطفال", flat)).toBe("حمام الأطفال");
    expect(said("لزوم غرفة الماستر وغرفة البنات", flat)).toBe("غرفة الماستر+غرفة البنات");
    expect(said("لزوم حمام الماستر", [{ nameAr: "حمام", kind: "BATHROOM" }])).toBe("حمام الماستر");
  });
});

describe("a first guess from the item's words", () => {
  const guess = (d: string, u: string, rooms?: NamedRoom[]) => {
    const r = suggestRule(d, u, rooms);
    return r ? [r.measure, [...r.rooms, ...r.names].join("+"), r.factor].join(" ").trim() : null;
  };
  it.each<[string, string, string | null]>([
    ["بياض داخلي (بؤج وطرطشة وبياض) للحوائط", "m2", "WALL_AREA  1"],
    ["لياسة أسفل أرضيات الريسبشن والمطبخ والحمامات", "m2", "FLOOR_AREA BATHROOM+KITCHEN+RECEPTION 1"],
    ["عزل أرضيات الحمامات والمطبخ والبلكونات", "m2", "WATERPROOFING BATHROOM+KITCHEN+BALCONY 1"],
    ["أسقف جبسية بيضاء", "m2", "CEILING_AREA RECEPTION+BEDROOM+BATHROOM+KITCHEN+CORRIDOR+OFFICE+OTHER 1"],
    ["أسقف جبسية خضراء مقاومة للرطوبة", "m2", "CEILING_AREA BATHROOM+KITCHEN 1"],
    ["قواطيع جبس بورد وشين", "m2", null], // as long as somebody drew them
    ["تجليد حوائط جبس بورد", "m2", null],
    ["تركيب وزرة", "lm", "SKIRTING RECEPTION+BEDROOM+CORRIDOR+BALCONY+OFFICE+OTHER 1"], // not where walls are tiled
    ["وزرة باركيه ارتفاع 8 سم", "lm", "SKIRTING BEDROOM 1"],
    ["عتب رخام للغرف والحمامات", "m2", "DOOR_WIDTH BATHROOM+BEDROOM 0.22"],
    ["عتب رخام أمام باب الشقة", "m2", null],
    ["عتب رخام أمام باب الشقة", "lm", null], // none of the rooms' doors is that one
    ["عتب رخام للغرف والحمامات", "lm", "DOOR_WIDTH BATHROOM+BEDROOM 1"],
    ["دهان أبواب خشب لاكيه", "m2", null], // doors are not walls
    ["دهان باب الشقة لاكيه", "m2", null],
    ["دهانات زيت للأبواب والشبابيك", "m2", null],
    ["دهانات بلاستيك للحوائط حول الأبواب", "m2", "WALL_AREA  1"],
    ["أبواب داخلية 0.90×2.20 كونتر قشرة", "pcs", "DOOR_COUNT BEDROOM+BATHROOM+KITCHEN 1"],
    ["كوالين ومفصلات ومقابض", "pcs", "DOOR_COUNT BEDROOM+BATHROOM+KITCHEN 1"],
    ["شبابيك وأبواب بلكونات UPVC", "m2", "WINDOW_AREA BALCONY 1"],
    ["دهانات بلاستيك جوتن: حوائط وأسقف", "m2", "WALLS_AND_CEILING  1"],
    ["تركيب باركيه HDF شامل الفوم", "m2", "FLOOR_AREA BEDROOM 1"],
    ["حوائط وأرضيات الحمامات — بورسلين 60×120", "m2", "FLOOR_AND_WALL_TILES BATHROOM 1"],
    ["حوائط وأرضيات بورسلين أسفل الباركيه", "m2", "FLOOR_AREA BEDROOM 1"],
    // a part of a room's walls is in no measure of the room
    ["سيراميك ديكوري — الحائط القصير بحمام الضيوف", "m2", null],
    ["سيراميك أرضية + 3 حوائط حمام الضيوف", "m2", null],
    ["دهان الحائط الخلفي بالريسبشن", "m2", null],
    ["مراحيض معلقة", "pcs", "ROOM_COUNT BATHROOM 1"],
    ["باب مصفح", "pcs", null],
    ["تأسيس الكهرباء كامل", "lumpsum", null],
    ["نجف", "pcs", null],
    // the trade named first is the work: the rest is what it comes with or goes under
    ["توريد وعمل مباني من الطوب ومحمل على البند تجهيز الأعتاب", "m2", null],
    ["عمل خرسانة خفيفة أسفل بلاط الأرضيات", "m2", "FLOOR_AREA  1"],
    ["بياض تخشين للحوائط مع تأميم بلسقالات الشبابيك", "m2", "WALL_AREA  1"],
    ["ورق حائط للريسبشن", "m2", null],
    ["كورنيشة جبس حول السقف", "lm", "PERIMETER  1"],
    ["كورنيشة حول ال Strech ceiling", "lm", null], // as long as that ceiling, not the room
  ])("%s", (d, u, expected) => expect(guess(d, u)).toBe(expected));
  it("one bathroom's tiles are measured from that bathroom", () => {
    expect(guess("حوائط وأرضيات بورسلين لزوم حمام غرفة الماستر", "m2", flat)).toBe(
      "FLOOR_AND_WALL_TILES حمام الماستر 1",
    );
    expect(guess("باركيه تركي لزوم غرف الأطفال والمعيشة", "m2", flat)).toBe("FLOOR_AREA غرفة الأطفال+غرفة المعيشة 1");
  });
});

const line = (id: string, description: string, unitCode = "m2", section = ""): LinkableLine => ({
  id,
  description,
  section,
  unitCode,
});

describe("the lines of one estimate, each surface in one of them", () => {
  const guesses = (lines: LinkableLine[], rooms?: NamedRoom[]) =>
    Object.fromEntries(
      [...suggestRules(lines, rooms)].map(([id, g]) => [id, [g.measure, ...g.rooms, ...g.names].join(" ")]),
    );

  it("a floor another line lays is not laid again with the walls", () => {
    const kitchen = line("kitchen", "توريد وتركيب حوائط وأرضيات بورسلين لزوم المطبخ");
    const bath = line("bath", "توريد وتركيب حوائط وأرضيات بورسلين لزوم حمام الماستر");
    const floors = line("floors", "توريد وتركيب سيراميك أرضيات الريسبشن والطرقة والمطبخ");
    expect(guesses([kitchen, bath, floors])).toEqual({
      kitchen: "WALL_TILES KITCHEN",
      bath: "FLOOR_AND_WALL_TILES حمام الماستر",
      floors: "FLOOR_AREA KITCHEN RECEPTION CORRIDOR",
    });
    expect(guesses([kitchen]).kitchen).toBe("FLOOR_AND_WALL_TILES KITCHEN");
    // half of its rooms are laid there: the other half still needs a floor
    const wet = line("wet", "توريد وتركيب حوائط وأرضيات بورسلين لزوم المطبخ والحمامات");
    expect(guesses([wet, floors]).wet).toBe("FLOOR_AND_WALL_TILES BATHROOM KITCHEN");
    // a room by its name, however it is spelled there
    const named = line("named", "تركيب سيراميك أرضيات لزوم حمام غرفة الماستر");
    expect(guesses([bath, named], flat).bath).toBe("WALL_TILES حمام الماستر");
  });
  it("tiles that name no floors go on those no other line lays", () => {
    const floors = line("floors", "توريد وتركيب بورسلين أرضيات");
    const parquet = line("parquet", "توريد وتركيب باركيه HDF");
    const kitchen = line("kitchen", "حوائط وأرضيات سيراميك المطبخ");
    const master = line("master", "حوائط وأرضيات سيراميك حمام الماستر");
    expect(guesses([floors]).floors).toBe("FLOOR_AREA");
    expect(guesses([floors, line("under", "بورسلين أسفل الباركيه")]).floors).toBe("FLOOR_AREA");
    expect(guesses([floors, line("buy", "توريد سيراميك أرضيات المطبخ"), parquet]).floors).toBe(
      "FLOOR_AREA RECEPTION BATHROOM CORRIDOR BALCONY OFFICE OTHER",
    );
    expect(guesses([floors, parquet, kitchen, master])).toEqual({
      floors: "FLOOR_AREA RECEPTION CORRIDOR BALCONY OFFICE OTHER",
      parquet: "FLOOR_AREA BEDROOM",
      kitchen: "FLOOR_AND_WALL_TILES KITCHEN",
      master: "FLOOR_AND_WALL_TILES حمام الماستر",
    });
    // once the rooms are known, the bathroom nobody named is one of the rest
    expect(guesses([floors, parquet, kitchen, master], flat).floors).toBe(
      "FLOOR_AREA RECEPTION CORRIDOR BALCONY OFFICE OTHER الحمام الرئيسي",
    );
  });
  it("what lies under the parquet, protects a floor or names no rooms lays nobody's floor", () => {
    const kitchen = line("kitchen", "حوائط وأرضيات بورسلين المطبخ");
    for (const other of [
      "توريد وفرش كرتون ومشمع لحماية بورسلين أرضيات المطبخ",
      "بورسلين أرضيات المطبخ أسفل الباركيه",
      "توريد وتركيب سيراميك أرضيات",
      "تكسير بلاط أرضيات المطبخ",
    ])
      expect(guesses([kitchen, line("other", other)]).kitchen).toBe("FLOOR_AND_WALL_TILES KITCHEN");
  });
  it("supplying tiles and laying them are two works on one floor", () => {
    const lay = line("lay", "مصنعية تركيب حوائط وأرضيات بورسلين المطبخ");
    expect(guesses([lay, line("buy", "توريد بورسلين أرضيات المطبخ")]).lay).toBe("FLOOR_AND_WALL_TILES KITCHEN");
    expect(guesses([lay, line("other lay", "مصنعية لصق بورسلين أرضيات المطبخ")]).lay).toBe("WALL_TILES KITCHEN");
  });
  it("the guests' bath is not the main one where both have tiles of their own", () => {
    const [guests, main] = [line("guests", "سيراميك حوائط حمام الضيوف"), line("main", "سيراميك حوائط الحمام الرئيسي")];
    expect(guesses([guests], flat)).toEqual({ guests: "WALL_TILES الحمام الرئيسي" });
    // this apartment has one of the two: the other line measures nothing, and says so
    expect(guesses([guests, main], flat)).toEqual({
      guests: "WALL_TILES حمام الضيوف",
      main: "WALL_TILES الحمام الرئيسي",
    });
    // a basin may well be listed under the bath's other name
    const basin = line("basin", "أحواض لزوم حمام الضيوف", "pcs");
    expect(guesses([basin, main], flat).basin).toBe("ROOM_COUNT الحمام الرئيسي");
  });
  it("white boards go where the green ones don't, and tiles' skirting where the parquet's doesn't", () => {
    const [white, green] = [line("white", "أسقف جبسية بيضاء"), line("green", "أسقف جبسية خضراء مقاومة للرطوبة")];
    expect(guesses([white, green])).toEqual({
      white: "CEILING_AREA RECEPTION BEDROOM CORRIDOR OFFICE OTHER",
      green: "CEILING_AREA BATHROOM KITCHEN",
    });
    // painted ceilings are no boards
    expect(guesses([white, line("paint", "دهان أسقف المطبخ")]).white).toBe(guesses([white]).white);
    const [tiles, parquet] = [
      line("tiles", "تركيب وزرة بورسلين", "lm"),
      line("parquet", "تركيب وزرة", "lm", "أعمال الباركيه"),
    ];
    expect(guesses([tiles, parquet])).toEqual({
      tiles: "SKIRTING RECEPTION CORRIDOR BALCONY OFFICE OTHER",
      parquet: "SKIRTING BEDROOM",
    });
  });
});

describe("a line and the measure sheet about the same thing", () => {
  const sheet = (nameAr: string, unitCode = "m2", places: string[] = []): LinkableSheet => ({
    key: nameAr,
    nameAr,
    unitCode,
    places,
  });
  const link = (lines: LinkableLine[], sheets: LinkableSheet[], rooms = flat) =>
    Object.fromEntries(suggestSheets(lines, sheets, rooms));

  it("by the words of the sheet's title and its unit", () => {
    const sheets = [sheet("مباني"), sheet("جبس — ابيض مربع"), sheet("جبس — اخضر مربع"), sheet("جبس — ماجنتك", "lm")];
    expect(link([line("as offices say it", "أسقف جبسية بيضاء")], sheets)).toEqual({
      "as offices say it": "جبس — ابيض مربع",
    });
    expect(
      link(
        [
          line("walls", "توريد وعمل مباني حوائط بسمك نصف طوبة"),
          line("white", "أسقف معلقة من ألواح جبسية ( أبيض ) كناوف", "m2", "أعمال الجبسون بورد"),
          line("green", "أسقف معلقة من ألواح جبسية ( اخضر ) مقاومة للرطوبة"),
          line("track", "تركيب مجرى ماجنتك تراك", "lm"),
          line("other unit", "تركيب مجرى ماجنتك تراك", "m2"),
        ],
        sheets,
      ),
    ).toEqual({
      walls: "مباني",
      white: "جبس — ابيض مربع",
      green: "جبس — اخضر مربع",
      track: "جبس — ماجنتك",
    });
  });
  it("the tab's own word is a trade: painted walls are not plastered or tiled walls, wallpaper is wallpaper anywhere", () => {
    const sheets = [sheet("نقاشة — حوائط"), sheet("جبس — ورق الحائط")];
    expect(link([line("plaster", "بياض تخشين للحوائط"), line("paint", "دهان بلاستيك للحوائط")], sheets)).toEqual({
      paint: "نقاشة — حوائط",
    });
    expect(link([line("paper", "طباعة ورق حائط نسيج")], sheets)).toEqual({ paper: "جبس — ورق الحائط" });
  });
  it("what the line is about beats what is said between its brackets", () =>
    expect(
      link(
        [
          line("led", "تركيب ليد بروفايل ( مسار الإضاءة المخفية بالسقف )", "lm"),
          line("cornice", "كورنيشة حول السقف ( شاملة التركيب بالليد )", "lm"),
        ],
        [sheet("جبس — ليد بروفايل", "lm"), sheet("جبس — بيت نور", "lm")],
      ),
    ).toEqual({ led: "جبس — ليد بروفايل" }));
  it("taking out walls, plaster and tiles is about none of them", () => {
    const sheets = [sheet("أرضيات — حوائط"), sheet("بلاط — حوائط"), sheet("نحاتة")];
    const out = line("out", "هدم وإزالة حوائط ومحارة وتكسير بلاط قديم", "m2", "أعمال النحاتة");
    expect(link([out, line("tiles", "تركيب بلاط حوائط الحمامات")], sheets)).toEqual({
      out: "نحاتة",
      tiles: "بلاط — حوائط",
    });
    // and the sheet of what was broken out is no other line's, whatever else that line clears away
    expect(link([line("walls", "مباني حوائط شاملة نقل ناتج التكسير")], [sheet("نحاتة")])).toEqual({});
  });
  it("of two lines about one sheet, the one that names its rooms has it", () => {
    const marble = sheet("رخام — معابر الرخام", "m2", ["حمام الماستر", "غرفة الأطفال", "باب بلكونة الريسبشن"]);
    const rooms = line("rooms", "عتب رخام للغرف والحمامات والبلكونات");
    const ownDoor = line("own door", "عتب رخام أمام باب الشقة");
    expect(link([rooms, ownDoor], [marble])).toEqual({ rooms: "رخام — معابر الرخام" });
    // the apartment's own door is in none of its rooms
    expect(link([ownDoor], [sheet("رخام — الرخام", "m2", ["حمام الماستر"])])).toEqual({});
    expect(link([ownDoor], [sheet("رخام — عتب باب الشقة")])).toEqual({ "own door": "رخام — عتب باب الشقة" });
  });
  it("a line about walls and ceilings is not measured from the sheet of one of them", () => {
    const split = [sheet("نقاشة — حوائط"), sheet("نقاشة — أسقف"), sheet("بلاط — أرضيات"), sheet("بلاط — حوائط")];
    expect(
      link(
        [
          line("paint", "توريد ودهان بلاستيك للحوائط والأسقف"),
          line("tiles", "تركيب بلاط أرضيات وحوائط الحمامات"),
          line("floors", "تركيب بلاط أرضيات"),
        ],
        split,
      ),
    ).toEqual({ floors: "بلاط — أرضيات" });
    // one sheet that holds both is the line's
    expect(link([line("paint", "توريد ودهان بلاستيك للحوائط والأسقف")], [sheet("نقاشة — حوائط وأسقف")])).toEqual({
      paint: "نقاشة — حوائط وأسقف",
    });
  });
  it("knows a room under the floor it was measured on", () => {
    const parquet = sheet("باركيه", "m2", ["الدور الأول · غرفة الماستر", "الدور الثاني · غرفة الأطفال"]);
    expect(link([line("kids", "توريد باركيه لزوم غرفة الماستر وغرفة الأطفال")], [parquet])).toEqual({ kids: "باركيه" });
  });
  it("one total is never given to two lines", () =>
    expect(
      link(
        [line("a", "تركيب اعمال الهيدن لاين", "lm"), line("b", "تركيب اعمال الهيدن لاين", "lm")],
        [sheet("بيت النور", "lm")],
      ),
    ).toEqual({}));
  it("a sheet measured in other rooms than the line names is not its quantity", () => {
    const parquet = sheet("باركيه", "m2", ["غرفة الماستر", "غرفة الأطفال", "غرفة المعيشة"]);
    const neck = sheet("عزل — رقبة زجاجة", "m2", ["الريسبشن", "غرفة الماستر"]);
    const wet = sheet("سباكة وعزل — أعمال عزل", "m2", ["الحمام الرئيسي", "المطبخ", "بلكونة الريسبشن"]);
    expect(link([line("one room", "توريد باركيه لزوم غرفة الماستر")], [parquet])).toEqual({});
    expect(link([line("rooms", "توريد باركيه لزوم الغرف")], [parquet])).toEqual({ rooms: "باركيه" });
    expect(
      link([line("wet", "عزل مائي لزوم أرضيات المطبخ والحمامات والبلكونات وعمل رقبة زجاجة")], [neck, wet]),
    ).toEqual({ wet: "سباكة وعزل — أعمال عزل" });
  });
  it("the doors and what they are fitted with are counted by one list of the doors", () => {
    const doors = sheet("خشب ابواب — عدد الأبواب الداخلية", "pcs", [
      "باب حمام ماستر",
      "باب غرفة أطفال",
      "باب طرقة جرار",
    ]);
    const lines = [
      line("doors", "توريد وتركيب باب 0.90×2.20 من الخشب الموسكي", "pcs", "أعمال الأبواب"),
      line("locks", "كالون و3 مفصلات لكل باب", "pcs", "أعمال الأبواب"),
      line("own", "باب مصفح", "pcs", "أعمال الأبواب"),
    ];
    expect(link(lines, [doors])).toEqual({ doors: doors.key, locks: doors.key });
    // a line for the bathrooms' doors is not for all of them
    expect(link([line("baths", "أبواب الحمامات", "pcs")], [doors])).toEqual({});
    // two lines share the doors out: neither is all of them, while each door still has its lock
    const sliding = line("sliding", "أبواب جرارة", "pcs", "أعمال الأبواب");
    expect(link([...lines, sliding], [doors])).toEqual({ locks: doors.key });
    // the file's own count has the apartment's door in it
    expect(link(lines, [sheet("خشب ابواب", "pcs"), doors])).toEqual({ doors: doors.key, locks: doors.key });
    expect(link(lines, [sheet("ابواب الدور الأول", "pcs"), sheet("ابواب الدور الثاني", "pcs")])).toEqual({});
  });
  it("a list of its tab that says more of the line is the one, also where it was measured elsewhere", () => {
    const vanities = sheet("رخام — الرخام", "m2", ["الحمام الرئيسي", "حمام الماستر"]);
    const thresholds = sheet("رخام — معابر الرخام", "m2", ["غرفة الماستر", "الحمام الرئيسي", "بلكونة الريسبشن"]);
    const rooms = line("rooms", "عتب رخام للغرف والحمامات");
    // it has the balconies' too: neither list is this line's, and the vanities least of all
    expect(link([rooms], [vanities, thresholds])).toEqual({});
    expect(link([line("all", "عتب رخام للغرف والحمامات والبلكونات")], [vanities, thresholds])).toEqual({
      all: thresholds.key,
    });
  });
  it("the threshold of the apartment's own door is in no other line's list", () => {
    const own = sheet("رخام — معابر الرخام — باب الشقة");
    const rooms = line("rooms", "عتب رخام أمام باب كل غرفة وحمام");
    const ownDoor = line("own door", "عتب رخام أمام باب الشقة");
    expect(link([rooms, ownDoor], [own])).toEqual({ "own door": own.key });
    // the door is in the hall: the list says so, and is still the door's
    expect(link([rooms, ownDoor], [{ ...own, places: ["المدخل"] }])).toEqual({ "own door": own.key });
  });
  it("lines choose again among the lists that are left, unless what is left has another line's list in it", () => {
    const [master, kids] = ["غرفة الماستر", "غرفة الأطفال"];
    const lines = [line("tiles", "تركيب وزرة بورسلين", "lm"), line("parquet", "تركيب وزرة", "lm", "أعمال الباركيه")];
    const parquet = sheet("باركيه — وزر", "lm", [master, kids]);
    // "بلاط & HDF" says both: the parquet's line takes it only once the tiles' line has
    expect(link(lines, [sheet("بلاط & HDF — وزر", "lm", ["الريسبشن"]), parquet])).toEqual({
      tiles: "بلاط & HDF — وزر",
      parquet: parquet.key,
    });
    expect(link(lines, [sheet("بلاط & HDF — وزر", "lm", ["الريسبشن", master, kids]), parquet])).toEqual({
      parquet: parquet.key,
    });
  });
  it("porcelain under the parquet is measured where the parquet goes, and leaves the parquet its list", () => {
    const under = line("under", "بورسلين أسفل الباركيه", "m2", "أعمال التكسيات والأرضيات");
    const floors = sheet("بلاط & HDF — أرضيات", "m2", ["المطبخ", "غرفة الماستر"]);
    const parquet = sheet("باركيه", "m2", ["غرفة الماستر", "غرفة الأطفال"]);
    expect(link([under], [floors])).toEqual({});
    expect(link([under], [floors, parquet])).toEqual({ under: parquet.key });
    expect(link([under, line("parquet", "تركيب باركيه HDF")], [parquet])).toEqual({ parquet: parquet.key });
  });
  it("sizes in the sheet's name are the line's", () => {
    const sheets = [sheet("كورنيشه ارتفاع 60 سم", "lm"), sheet("كورنيشه ارتفاع 90 سم", "lm")];
    expect(
      link([line("90", "كورنيشة حجر بارتفاع 90 سم", "lm"), line("40", "كورنيشة حجر بارتفاع 40 سم", "lm")], sheets),
    ).toEqual({
      "90": "كورنيشه ارتفاع 90 سم",
    });
  });
});
