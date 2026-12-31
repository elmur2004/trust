/**
 * First guesses at where a line's quantity comes from, by its words and its unit: a measure sheet about the same thing,
 * or a measure of the rooms it names. Only suggestions: the take-off page and the import show them to be changed.
 */
import { normalizeArabic } from "@/lib/arabic";
import { remembered } from "@/lib/remembered";
import { kindOfName, OWN_DOOR, placesIn, roomKey, type NamedRoom } from "./room-words";
import { ROOM_KINDS, type Measure, type RoomKind } from "./takeoff";

const has = (text: string, ...words: string[]) => words.some((w) => text.includes(w));

/** What an item is, without what comes with it and how it is done: "… لزوم الحمامات ومحمل على البند …". */
const BOILERPLATE =
  /(^| )(و?محمل|و?محملا|(و?الفيه|و?البند|و?السعر) (ت|ي)?شمل|مع نهو|مع ونهو|طبقا|و?يتم التنفيذ|مع الاخذ|و?يجب|علي ان|بالاضافه|و?من عينه)( |$)/;
const spaced = (text: string) => text.replace(/[^\p{L}\p{N}*.×]+/gu, " ").trim();
const upToBoilerplate = (t: string) => {
  const cut = t.search(BOILERPLATE);
  return cut > 12 ? t.slice(0, cut) : t;
};
const workOf = remembered((description: string) => upToBoilerplate(spaced(normalizeArabic(description))));

const WET: RoomKind[] = ["BATHROOM", "KITCHEN"];
const WITH_OWN_DOOR: RoomKind[] = ["BEDROOM", "BATHROOM", "KITCHEN"];
/** Where walls are tiled there is no skirting, and nobody hangs gypsum boards outdoors. */
const WITH_SKIRTING = ROOM_KINDS.filter((k) => !WET.includes(k));
const WITH_BOARDS = ROOM_KINDS.filter((k) => k !== "BALCONY");

const DOOR = /(^| )(ال)?(باب|ابواب)( |$)/;
const WOODEN = /خشب/;
/** "للأبواب", "والشبابيك": what is painted, or tiled around, that is no wall. */
const JOINERY = /(^| )(و?(ال|لل|ل|ب)?)(باب|ابواب|شباك|شبابيك)( |$)/;
/** What a door is fitted with, priced on a line of its own: one for each door. */
const FITTINGS = /كالون|كوالين|مفصل|مقبض|مقابض|(^| )(ال)?اكر/;
const PARQUET = /باركيه|hdf/;
/** Porcelain laid under the parquet: a floor of its own, where the parquet goes and on no wall. */
const UNDER_PARQUET = /(تحت|اسفل) (ال)?(باركيه|hdf)/;
/** "الحائط القصير", "3 حوائط": a part of a room's walls, which its sizes don't tell. */
const SOME_WALLS = /(^| )([وب]?ال|و?لل)حايط( |$)|(^| )\d+ (حوايط|حيطان)( |$)/;
const PARTITION = /قاطوع|قواطيع|قواطع|بارتشن|برتشن|تجليد|تجاليد/;
/** As offices spell it: "stretch", "strech", "stertch". */
const STRETCH = /st[er]+t?ch/i;

/** The wall is as thick as a half brick with its plaster: what a marble threshold covers. */
export const THRESHOLD_DEPTH = "0.22";

type Work =
  | "demolition"
  | "masonry"
  | "insulation"
  | "threshold"
  | "windows"
  | "plaster"
  | "paint"
  | "gypsum"
  | "tiles"
  | "parquet"
  | "screed"
  | "other";
/** The trade named first is the work; the ones after it are what it goes over, under or with. */
const WORKS: [Work, RegExp][] = [
  ["demolition", /(^| )(ال)?(هدم|ازاله|تكسير|نحات|فك)/],
  ["masonry", /(^| )(ال)?(مباني|طوب)/],
  ["insulation", /(^| )(ال)?عزل/],
  ["threshold", /(^| )(ال)?(عتب|عتبات|اعتاب|معابر)( |$)/],
  ["windows", /شباك|شبابيك|الوميتال|pvc/],
  ["plaster", /محاره|(^| )(ال)?بياض|طرطشه/],
  ["paint", /دهان|نقاشه|معجون/],
  ["gypsum", /جبس/],
  ["tiles", /سيراميك|بورسلين|تكسي|(^| )(ال)?بلاط( |$)/],
  ["parquet", PARQUET],
  ["screed", /لياسه|ميده|خرسان|(^| )(و|ال)?صب( |ه)/],
  ["other", /(^| )(ال)?(ورق|رخام|جرانيت|حجر|تجليد|تجاليد|ستارت|stretch|stertch)/],
];
const workNamedFirst = (t: string): Work | null => {
  const found = WORKS.map(([w, re]) => [w, t.search(re)] as const).filter(([, at]) => at >= 0);
  return found.length ? found.reduce((a, b) => (b[1] < a[1] ? b : a))[0] : null;
};

export interface Guess {
  measure: Measure;
  rooms: RoomKind[];
  names: string[];
  factor: string;
}
/**
 * What an item is measured from, by its words and its unit ("m2", "lm", "pcs"), in the rooms it names: `rooms` are the
 * apartment's own once they are entered. Null when the words don't say.
 */
export function suggestRule(description: string, unitCode: string, rooms?: NamedRoom[]): Guess | null {
  const t = workOf(description);
  const { kinds, names } = placesIn(t, rooms);
  const rule = (measure: Measure, usual: RoomKind[] = [], factor = "1"): Guess => ({
    measure,
    rooms: kinds.length || names.length ? kinds : usual,
    names,
    factor,
  });
  const walls = has(t, "حوايط", "حايط", "حيطان");
  const ceilings = has(t, "سقف", "اسقف");
  const floors = has(t, "ارضي");
  const work = workNamedFirst(t);
  if (unitCode === "lm") {
    if (has(t, "وزر", "بانوه")) return rule("SKIRTING", PARQUET.test(t) ? ["BEDROOM"] : WITH_SKIRTING);
    if (work === "threshold") return OWN_DOOR.test(t) ? null : rule("DOOR_WIDTH", WITH_OWN_DOOR);
    // around a stretch ceiling it is as long as that ceiling's own sides
    if (has(t, "كورنيش")) return STRETCH.test(t) ? null : rule("PERIMETER");
    return null;
  }
  if (unitCode === "m2") {
    switch (work) {
      case "insulation":
        return rule("WATERPROOFING", [...WET, "BALCONY"]);
      case "threshold":
        return OWN_DOOR.test(t) ? null : rule("DOOR_WIDTH", WITH_OWN_DOOR, THRESHOLD_DEPTH);
      case "windows":
        return rule("WINDOW_AREA");
      case "plaster":
      case "paint":
        if (SOME_WALLS.test(t) || (!walls && !ceilings && JOINERY.test(t))) return null;
        if (ceilings && !walls) return rule("CEILING_AREA");
        if (walls && !ceilings) return rule("WALL_AREA");
        return rule(work === "plaster" ? "WALL_AREA" : "WALLS_AND_CEILING");
      case "gypsum":
        if (!ceilings && (walls || PARTITION.test(t))) return null;
        return rule("CEILING_AREA", has(t, "خضرا", "اخضر", "رطوبه") ? WET : WITH_BOARDS);
      case "tiles":
        if (UNDER_PARQUET.test(t)) return rule("FLOOR_AREA", ["BEDROOM"]);
        if (SOME_WALLS.test(t)) return null;
        return walls ? rule(floors ? "FLOOR_AND_WALL_TILES" : "WALL_TILES", WET) : rule("FLOOR_AREA");
      case "parquet":
        return rule("FLOOR_AREA", ["BEDROOM"]);
      case "screed":
        return rule("FLOOR_AREA");
      default:
        return work === null && floors ? rule("FLOOR_AREA") : null;
    }
  }
  if (unitCode === "pcs") {
    if (has(t, "مصفح") || OWN_DOOR.test(t)) return null;
    if (has(t, "كالون", "كوالين", "مفصلات", "مقابض", "ابواب", "باب ")) return rule("DOOR_COUNT", WITH_OWN_DOOR);
    if (has(t, "شباك", "شبابيك")) return rule("WINDOW_COUNT");
    if (has(t, "تكييف")) return rule("AC_UNITS");
    if (has(t, "بريزه", "برايز")) return rule("SOCKET_POINTS");
    if (has(t, "نقطه", "نقط", "مخرج")) {
      if (has(t, "سباكه", "تغذيه", "صرف", "مياه")) return rule("WATER_POINTS");
      if (has(t, "كهربا", "اناره", "اضاءه")) return rule("LIGHT_POINTS");
      return null;
    }
    if (has(t, "حوض", "احواض", "مرحاض", "مراحيض", "شطاف", "خزان", "اكسسوار", "مراي", "سيكوريت", "كابينه", "شفاط"))
      return rule("ROOM_COUNT", ["BATHROOM"]);
  }
  return null;
}

// ───────────── the tiles of one estimate ─────────────

/** Supplying tiles and laying them are two works on one floor; most lines are for both, or don't say. */
const halfOf = (t: string) => {
  const [supply, lay] = [/توريد/.test(t), /تركيب|لصق|مصنعي/.test(t)];
  return supply === lay ? null : supply ? "supply" : "lay";
};
/** Covering a floor, or doing up an old one, is not tiling it. */
const NOT_LAID = /حمايه|كرتون|مشمع|(^| )(ال)?جلي( |$)/;
/** The line leaves a floor ready to walk on: not what goes under it, nor what keeps it clean. */
export function finishesFloors(description: string, unitCode: string): boolean {
  const t = workOf(description);
  const work = workNamedFirst(t);
  if (unitCode !== "m2" || UNDER_PARQUET.test(t) || NOT_LAID.test(t)) return false;
  if (work === "tiles") return tilesOf(description, unitCode)!.floors;
  return work === "parquet" || ((work === "other" || work === null) && has(t, "ارضي"));
}
/** What a line of tiles is laid on, by its words; null for another work, and for what lies under the parquet. */
export function tilesOf(description: string, unitCode: string) {
  const t = workOf(description);
  if (unitCode !== "m2" || workNamedFirst(t) !== "tiles" || UNDER_PARQUET.test(t) || NOT_LAID.test(t)) return null;
  const walls = has(t, "حوايط", "حايط", "حيطان");
  return { walls, floors: !walls || has(t, "ارضي"), half: halfOf(t) };
}
/** Two lines do the same to a floor or a wall, unless one only supplies what the other only lays. */
export const sameHalf = (a: string, b: string) => {
  const [x, y] = [halfOf(workOf(a)), halfOf(workOf(b))];
  return !x || !y || x === y;
};

/**
 * The first guesses for all the lines of an estimate, each surface in one of them:
 * - a floor is tiled once: where one line lays the floors of the reception and the kitchen, the line of "the kitchen's
 *   walls and floors" is left with its walls;
 * - tiles that name no floors go on those no other line lays: with parquet in the bedrooms, in all the other rooms;
 * - two baths with tiles of their own are two baths: "the guests'" is the main one by another name only while no other
 *   line tiles the main one;
 * - boards and skirting that name no rooms go where those that do name theirs don't: the green boards are the wet
 *   rooms', the parquet's skirting the bedrooms'.
 */
export function suggestRules(
  lines: (Pick<LinkableLine, "id" | "description" | "unitCode"> & { section?: string })[],
  rooms?: NamedRoom[],
): Map<string, Guess> {
  const found = lines.flatMap((l) => {
    const guess = suggestRule(l.description, l.unitCode, rooms);
    if (!guess) return [];
    const ofParquet = guess.rooms === WITH_SKIRTING && PARQUET.test(normalizeArabic(l.section ?? "").toLowerCase());
    return [
      {
        id: l.id,
        description: l.description,
        // skirting is one work, of whatever it is
        work: guess.measure === "SKIRTING" ? "skirting" : workNamedFirst(workOf(l.description)),
        tiles: tilesOf(l.description, l.unitCode),
        isFloor: finishesFloors(l.description, l.unitCode),
        // what the words alone call its rooms, whatever the apartment calls them
        said: suggestRule(l.description, l.unitCode)!,
        guess: ofParquet ? { ...guess, rooms: ["BEDROOM" as const] } : guess,
      },
    ];
  });
  const tiled = found.flatMap((f) => (f.tiles ? [{ ...f, tiles: f.tiles, keys: f.said.names.map(roomKey) }] : []));
  const guesses = new Map(found.map((f) => [f.id, f.guess]));

  for (const f of tiled) {
    const others = tiled.filter((x) => x !== f && sameHalf(x.description, f.description));
    const borrowed = f.guess.names.map(roomKey).filter((k) => !f.keys.includes(k));
    if (borrowed.some((k) => others.some((x) => x.keys.includes(k)))) guesses.set(f.id, f.said);
    if (f.guess.measure !== "FLOOR_AND_WALL_TILES") continue;
    const guess = guesses.get(f.id)!;
    // a line that names no rooms says nothing about whose floor it is
    const floors = others.filter((x) => !x.tiles.walls).map((x) => x.guess);
    const laid = (kind: RoomKind, name?: string) =>
      floors.some((x) => x.rooms.includes(kind) || (!!name && x.names.some((n) => roomKey(n) === roomKey(name))));
    if (guess.rooms.every((k) => laid(k)) && guess.names.every((n) => laid(kindOfName(n), n)))
      guesses.set(f.id, { ...guess, measure: "WALL_TILES" });
  }
  for (const f of tiled) {
    const guess = guesses.get(f.id)!;
    if (guess.measure !== "FLOOR_AREA" || f.tiles.walls || guess.rooms.length || guess.names.length) continue;
    const others = found
      .filter((x) => x.id !== f.id && x.isFloor && sameHalf(x.description, f.description))
      .map((x) => guesses.get(x.id)!)
      .filter(
        (g) => (g.measure === "FLOOR_AREA" || g.measure === "FLOOR_AND_WALL_TILES") && g.rooms.length + g.names.length,
      );
    const laid = (kind: RoomKind, name: string) =>
      others.some((g) => g.rooms.includes(kind) || g.names.some((n) => roomKey(n) === roomKey(name)));
    // of a kind another line lays a part of, the rest goes by name, once there are rooms to name
    const named = (k: RoomKind) => others.some((g) => g.rooms.includes(k) || g.names.some((n) => kindOfName(n) === k));
    const left = {
      rooms: ROOM_KINDS.filter((k) => !named(k)),
      names: (rooms ?? []).flatMap(({ kind, nameAr }) =>
        nameAr && named(kind) && !laid(kind, nameAr) ? [nameAr] : [],
      ),
    };
    if (others.length && left.rooms.length + left.names.length) guesses.set(f.id, { ...guess, ...left });
  }
  for (const f of found) {
    const everywhere = f.guess.rooms;
    if (everywhere !== WITH_SKIRTING && everywhere !== WITH_BOARDS) continue;
    const others = found.filter((x) => x.work === f.work && x.guess.measure === f.guess.measure).map((x) => x.guess);
    const taken = others.filter((g) => g.rooms !== everywhere).flatMap((g) => g.rooms);
    const left = everywhere.filter((k) => !taken.includes(k));
    if (left.length < everywhere.length && left.length) guesses.set(f.id, { ...f.guess, rooms: left });
  }
  return guesses;
}

// ───────────── a line and the measure sheet about the same thing ─────────────

/** Where on the building; without the trade they say nothing: painted walls are not tiled walls. */
const SURFACES = [/ارضي/, /حوايط/, /سقف/];
const TAKING_OUT = /نحات|هدم|تكسير|(^| )(و|ال)?ازاله/;
/** What a measure sheet and a line can both be about. */
const TOPICS = [
  ...SURFACES,
  TAKING_OUT,
  /(^| )(ال)?(مباني|طوب)/,
  /محاره|(^| )(ال)?بياض/,
  /دهان|نقاش|معجون/,
  /لياسه|ميده|خرسان|(^| )(و|ال)?صب( |ه|$)/,
  /رقب/,
  /(^| )(ال)?عزل/,
  /جبس/,
  /(^| )(ال)?(ابيض|بيضا)/,
  /اخضر|خضرا/,
  /ستاير|ستار[هة]?( |$)/,
  /بيت (ال)?نور|هيدن|hidden|مخفي/,
  /ماجن|مجنت|magnet/,
  /ليد|(^| )led/,
  /سبوت/,
  /كورنيش|كرانيش/,
  /حليه|حليات|حلايا/,
  /سيراميك|بورسلين|تكسي|(^| )(ال)?بلاط( |$)/,
  /شطف/,
  /وزر/,
  PARQUET,
  /رخام|جرانيت/,
  /عتب( |ات)|اعتاب|معابر/,
  /شباك|شبابيك|pvc|الوميتال/,
  DOOR,
  WOODEN,
  /ديكور|تجليد|تجاليد/,
  /ورق (ال)?حايط/,
  /تكييف|فريون/,
  /صاج/,
  /شاسيه|حديد/,
  /(^| )(ال)?حجر/,
  /واجه/,
  /سلم|سلالم/,
  /(^| )(ال)?سور( |$)/,
  STRETCH,
];
const DEMOLITION = TOPICS.indexOf(TAKING_OUT);
const DOORS = TOPICS.indexOf(DOOR);
const WOOD = TOPICS.indexOf(WOODEN);
const heightsOf = (text: string) => [...text.matchAll(/(\d+) ?سم/g)].map((m) => m[1]);

export interface LinkableLine {
  id: string;
  description: string;
  section: string;
  unitCode: string;
}
export interface LinkableSheet {
  key: string;
  nameAr: string;
  unitCode: string;
  /** Where its rows were measured. */
  places: string[];
}

/** How a line speaks of each topic: 2 = it is about it, 1 = said between brackets or by its section; and where. */
const subjectOf = remembered((description: string, section: string) => {
  const text = upToBoilerplate(normalizeArabic(description).replace(/\s+/g, " "));
  const own = spaced(text.replace(/\([^)]*(\)|$)/g, " "));
  const all = spaced(`${text} ${normalizeArabic(section)}`);
  const weight = TOPICS.map((re) => (re.test(own) ? 2 : re.test(all) ? 1 : 0));
  return { weight, first: TOPICS.map((re) => own.search(re)), heights: heightsOf(spaced(text)) };
});

/** What a sheet's name says it measures: its own title, and the trade of the tab it stands in ("جبس — ورق الحائط"). */
const namesOf = remembered((sheet: string) => {
  const topics = (text: string) => TOPICS.flatMap((re, i) => (re.test(spaced(normalizeArabic(text))) ? [i] : []));
  const [tab, ...rest] = sheet.split(" — ");
  const own = topics(rest.join(" "));
  const ownDoor = OWN_DOOR.test(spaced(normalizeArabic(sheet)));
  return own.length ? { tab, ownDoor, own, trade: topics(tab!) } : { tab, ownDoor, own: topics(sheet), trade: [] };
});

const saysMore = (a: number[], b: number[]) => a.length > b.length && b.every((x) => a.includes(x));

/** The surfaces a sheet is of, apart from its trade: the walls and the ceilings of one trade are two sheets. */
const surfacesOf = (s: { own: number[]; trade: number[] }) => {
  const of = (surface: boolean) => (x: number) => x < SURFACES.length === surface;
  return {
    surfaces: s.own.filter(of(true)),
    trade: [...new Set([...s.own, ...s.trade].filter(of(false)))].sort((a, b) => a - b).join(),
  };
};

/**
 * The measure sheet each line is about: of its unit, in no other rooms than the line names, and with every subject of
 * the sheet's title in the line. Breaking out walls, plaster and tiles is about none of the three: such a line and the
 * sheets of that trade go only with each other. The line that is most about a sheet wins ("ليد بروفايل" over a cornice
 * that comes with one), then the lines that are left choose among the sheets that are left; a sheet two lines fit alike
 * is left to the user: one total given to both would be paid twice. So is a line about the walls and the ceilings of a
 * trade that has a sheet for each: either of them is half of it.
 * Only the list of the doors is for more than one line: the doors, and what each of them is fitted with.
 */
export function suggestSheets(lines: LinkableLine[], sheets: LinkableSheet[], rooms?: NamedRoom[]) {
  const all = sheets.map((s) => ({
    ...s,
    ...namesOf(s.nameAr),
    heights: heightsOf(spaced(normalizeArabic(s.nameAr))),
    // "الدور الأول · حمام الماستر" is the master's bathroom, and "باب حمام الماستر" the way into it
    where: s.places
      .map((p) =>
        p
          .split(" · ")
          .at(-1)!
          .replace(/^(ال)?باب\s+/, ""),
      )
      .map((p) => ({ kind: kindOfName(p), key: roomKey(p) }))
      .filter((p) => p.kind !== "OTHER"),
  }));
  const isDoors = (s: (typeof all)[number]) =>
    s.unitCode === "pcs" && s.own.includes(DOORS) && s.own.every((x) => x === DOORS || x === WOOD);
  const [listed, known] = [all.filter(isDoors), all.filter((s) => !isDoors(s))];
  // of a list with the apartment's own door and one without it, the lines are about the second
  const doors = listed.length > 1 ? listed.filter((s) => /داخلي/.test(normalizeArabic(s.nameAr))) : listed;
  const fits = lines.flatMap((l) => {
    const about = subjectOf(l.description, l.section);
    const work = workOf(l.description);
    const { kinds, names } = placesIn(work, rooms);
    const keys = new Set(names.map(roomKey));
    const anywhere = !kinds.length && !keys.size;
    const parquet = anywhere && UNDER_PARQUET.test(work);
    const demolition = workNamedFirst(work) === "demolition";
    const ownDoor = OWN_DOOR.test(work);
    return (
      known
        .filter((s) => s.unitCode === l.unitCode && s.own.length > 0 && s.own.every((x) => about.weight[x]))
        .filter((s) => [...s.own, ...s.trade].includes(DEMOLITION) === demolition)
        .map((s) => ({ ...s, inTrade: Math.max(0, ...s.trade.map((x) => about.weight[x]!)) }))
        .filter((s) => s.inTrade || !s.trade.length || s.own.some((x) => x >= SURFACES.length))
        .filter((s) => !s.heights.length || s.heights.some((h) => about.heights.includes(h)))
        // its tab has a list that says more of what the line is about, in these rooms or not
        .filter((s, _, all) => !all.some((x) => x.tab === s.tab && saysMore(x.own, s.own)))
        .filter((s) =>
          s.where.every((p) =>
            anywhere ? !parquet || p.kind === "BEDROOM" : kinds.includes(p.kind) || keys.has(p.key),
          ),
        )
        .filter((s) => (ownDoor ? s.ownDoor || !s.where.length : !s.ownDoor))
        .map((s) => ({
          line: l.id,
          sheet: s.key,
          score:
            s.own.reduce((n, x) => n + about.weight[x]!, 0) +
            s.inTrade +
            s.heights.length +
            // it names the rooms the sheet was measured in; another like it that names none is about somewhere else
            (!anywhere && s.where.length ? 1 : 0),
          // the earlier it is named, the more the line is about it
          at: Math.min(...s.own.map((x) => (about.first[x]! < 0 ? Infinity : about.first[x]!))),
          ...surfacesOf(s),
        }))
        // another sheet of its trade is of a surface this one is not: this is a part of what the line is about
        .filter((f, _, all) => all.every((x) => x.trade !== f.trade || x.surfaces.every((y) => f.surfaces.includes(y))))
    );
  });
  type Fit = (typeof fits)[number];
  const better = (a: Fit, b: Fit) => b.score - a.score || (a.at === b.at ? 0 : a.at - b.at);
  const isBest = (f: Fit, of: Fit[]) => of.every((x) => x === f || better(f, x) < 0);
  const counted = doors.length === 1 ? linesOfDoors(lines, doors[0]!.where, rooms) : [];
  const links = new Map(counted.map((id) => [id, doors[0]!.key]));
  for (let left = fits, won: Fit[] = []; left.length;) {
    won = left.filter((f) =>
      [left.filter((x) => x.line === f.line), left.filter((x) => x.sheet === f.sheet)].every((of) => isBest(f, of)),
    );
    if (!won.length) break;
    for (const f of won) links.set(f.line, f.sheet);
    left = left.filter((f) => !won.some((w) => w.line === f.line || w.sheet === f.sheet));
  }
  // the skirting in the tab of all the floors has the parquet's in it: a part of that list is another line's already
  const given = new Set(links.values());
  const holds = (a: (typeof all)[number], b: (typeof all)[number]) =>
    a !== b &&
    a.own.join() === b.own.join() &&
    b.trade.every((x) => a.trade.includes(x)) &&
    b.where.length > 0 &&
    b.where.every((p) => a.where.some((x) => x.key === p.key));
  const shared = all.filter((a) => given.has(a.key) && all.some((b) => given.has(b.key) && holds(a, b)));
  return new Map([...links].filter(([, sheet]) => !shared.some((s) => s.key === sheet)));
}

/**
 * The lines a list of the doors counts: the one line of doors for every room that has its own, and those of what a door
 * is fitted with. Where two lines share the doors out, each is counted in the rooms it names.
 */
function linesOfDoors(lines: LinkableLine[], where: { kind: RoomKind; key: string }[], rooms?: NamedRoom[]) {
  const asks = lines.flatMap((l) => {
    const guess = suggestRule(l.description, l.unitCode, rooms);
    if (guess?.measure !== "DOOR_COUNT") return [];
    const keys = new Set(guess.names.map(roomKey));
    const whole = where.every(
      (p) => !WITH_OWN_DOOR.includes(p.kind) || guess.rooms.includes(p.kind) || keys.has(p.key),
    );
    const t = workOf(l.description);
    const [door, fitting] = [t.search(DOOR), t.search(FITTINGS)];
    return whole ? [{ id: l.id, isDoor: fitting < 0 || (door >= 0 && door < fitting) }] : [];
  });
  const own = asks.filter((x) => x.isDoor);
  return [...(own.length === 1 ? own : []), ...asks.filter((x) => !x.isDoor)].map((x) => x.id);
}
