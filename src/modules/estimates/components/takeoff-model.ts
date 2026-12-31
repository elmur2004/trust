/** The take-off page's form, free of React: rooms, measure sheets and rules as typed text, and what they come to. */
import { normalizeArabic } from "@/lib/arabic";
import { normalizeNumberInput } from "@/lib/digits";
import { D, type Decimal } from "@/lib/money";
import { evalSum } from "@/lib/typed-sum";
import type { TakeoffFile } from "../import/takeoff-parse";
import { kindOfName, OWN_DOOR, roomKey } from "../room-words";
import { MAX_FLOORS } from "../schema";
import { finishesFloors, suggestRule, suggestRules, suggestSheets, type Guess } from "../suggest";
import type { TakeoffDto } from "../work-repo";
import {
  measureRoom,
  parseRoomRows,
  pastedTable,
  roomGaps,
  roomsOf,
  rowQty,
  sheetQty,
  sizesOf,
  SIZES as SHEET_SIZES,
  takeoffQty,
  type LineMeasure,
  type OpeningKind,
  type RoomKind,
  type RoomSize,
  type SheetRow,
  type Size,
} from "../takeoff";

export const DIMENSIONS = [
  "length",
  "width",
  "height",
  "tileHeight",
  "floorArea",
  "perimeter",
  "waterproofHeight",
] as const;
export const SIZES = ["ceilingDrop", "doorWidth", "doorHeight", "windowWidth", "windowHeight"] as const;
export const COUNTS = [
  "count",
  "doorCount",
  "windowCount",
  "lightPoints",
  "socketPoints",
  "waterPoints",
  "acUnits",
] as const;
export type NumberField = (typeof DIMENSIONS)[number] | (typeof SIZES)[number] | (typeof COUNTS)[number] | "wallExtra";

export interface OpeningForm {
  key: string;
  kind: OpeningKind;
  count: string;
  width: string;
  height: string;
}
export type RoomForm = Record<NumberField, string> & {
  key: string;
  nameAr: string;
  level: string;
  kind: RoomKind;
  /** The kind was picked by hand: typing the name no longer changes it. */
  kindPicked: boolean;
  openings: OpeningForm[];
};
export interface RowForm extends Record<Size | "count", string> {
  key: string;
  place: string;
  label: string;
  deduct: boolean;
}
export interface SheetForm {
  key: string;
  /** Its id once saved. */
  id: string | null;
  nameAr: string;
  unitCode: string;
  rows: RowForm[];
}
export interface RuleForm {
  measure: LineMeasure | null;
  /** The key of a sheet, with SHEET. */
  sheet: string | null;
  rooms: RoomKind[];
  /** Rooms by their names, besides the kinds. */
  names: string[];
  factor: string;
  extra: string;
  manual: boolean;
}
export const NOT_LINKED: RuleForm = {
  measure: null,
  sheet: null,
  rooms: [],
  names: [],
  factor: "1",
  extra: "0",
  manual: false,
};

const ALL_NUMBERS = [...DIMENSIONS, ...SIZES, ...COUNTS, "wallExtra"] as const;

export const roomForms = (rooms: TakeoffDto["rooms"]): RoomForm[] =>
  rooms.map((r) => ({
    key: r.id,
    nameAr: r.nameAr,
    level: r.level ?? "",
    kind: r.kind,
    kindPicked: true,
    openings: r.openings.map((o, i) => ({ ...o, key: `${r.id}-${i}`, count: String(o.count) })),
    ...(Object.fromEntries(ALL_NUMBERS.map((f) => [f, r[f] === null ? "" : String(r[f])])) as Record<
      NumberField,
      string
    >),
  }));

export const sheetForms = (sheets: TakeoffDto["sheets"]): SheetForm[] =>
  sheets.map((s) => ({
    key: s.id,
    id: s.id,
    nameAr: s.nameAr,
    unitCode: s.unitCode,
    rows: s.rows.map((r, i) => ({
      key: `${s.id}-${i}`,
      place: r.place ?? "",
      label: r.label ?? "",
      deduct: r.deduct,
      count: r.count ?? "",
      length: r.length ?? "",
      width: r.width ?? "",
      height: r.height ?? "",
    })),
  }));

export const ruleForms = (data: TakeoffDto): Record<string, RuleForm> =>
  Object.fromEntries(
    data.sections.flatMap((s) =>
      s.lines.map(({ id, measure, sheet, rooms, names, factor, extra, manual }) => [
        id,
        { measure, sheet, rooms, names, factor, extra, manual },
      ]),
    ),
  );

const EMPTY: Record<NumberField, string> = {
  length: "",
  width: "",
  height: "",
  tileHeight: "",
  floorArea: "",
  perimeter: "",
  waterproofHeight: "",
  ceilingDrop: "0",
  doorWidth: "0.9",
  doorHeight: "2.2",
  windowWidth: "0",
  windowHeight: "0",
  count: "1",
  doorCount: "0",
  windowCount: "0",
  lightPoints: "0",
  socketPoints: "0",
  waterPoints: "0",
  acUnits: "0",
  wallExtra: "0",
};

/** A new room starts with the floor, the ceiling, the door and the window of the one above it. */
export const newRoom = (key: string, above?: RoomForm): RoomForm => ({
  key,
  nameAr: "",
  level: above?.level ?? "",
  kind: "OTHER",
  kindPicked: false,
  openings: [],
  ...EMPTY,
  ...(above
    ? {
        height: above.height,
        doorWidth: above.doorWidth,
        doorHeight: above.doorHeight,
        windowWidth: above.windowWidth,
        windowHeight: above.windowHeight,
        doorCount: "1",
      }
    : { doorCount: "1" }),
});

/** Another room like this one: its openings are its own. */
export const copyOfRoom = (r: RoomForm, key: () => string): RoomForm => ({
  ...r,
  key: key(),
  openings: r.openings.map((o) => ({ ...o, key: key() })),
});

export const renamed = (r: RoomForm, nameAr: string): RoomForm => ({
  ...r,
  nameAr,
  kind: r.kindPicked ? r.kind : kindOfName(nameAr),
});

/** Pasted rows replace the room they were pasted into and follow it. Null = not a table. */
export function pasteRooms(rooms: RoomForm[], at: number, text: string, key: () => string) {
  const rows = parseRoomRows(text, normalizeNumberInput);
  if (!rows?.length) return null;
  const base = rooms[at];
  const added = rows.map((r) => ({
    ...newRoom(key(), base),
    nameAr: r.nameAr,
    kind: r.kind,
    kindPicked: false,
    length: r.length ?? "",
    width: r.width ?? "",
    height: r.height ?? base?.height ?? "",
    doorCount: String(r.doorCount),
    windowCount: String(r.windowCount),
  }));
  return { rooms: [...rooms.slice(0, at), ...added, ...rooms.slice(at + 1)], added: added.length };
}

const NUMBER = /^\d+(\.\d{1,3})?$/;
const WHOLE = /^\d{1,3}$/;
const FACTOR = /^\d+(\.\d{1,4})?$/;
const SIGNED = /^-?\d+(\.\d{1,3})?$/;
const isCount = (f: NumberField) => (COUNTS as readonly string[]).includes(f);

/** What was typed as a plain number: digits as they are, or what a sum comes to ("3.6+4.2*2" → "12"). */
const numberOf = (text: string) => {
  const v = normalizeNumberInput(text);
  return v === "" || SIGNED.test(v) ? v : (evalSum(text) ?? v);
};
/** The value to show in place of a sum once its cell is left; null when what is typed is not a sum. */
export const settled = (text: string) => evalSum(text);

/** The value of a field as the server takes it, or null when it is not a number. */
export const fieldValue = (f: NumberField, text: string): string | null => {
  if (f === "wallExtra") return extraValue(text);
  const v = numberOf(text);
  if (v === "") return (DIMENSIONS as readonly string[]).includes(f) ? "" : EMPTY[f];
  if (!(isCount(f) ? WHOLE : NUMBER).test(v)) return null;
  if (f === "waterproofHeight" && Number(v) > 5) return null;
  return f === "count" && Number(v) < 1 ? null : v;
};
export const factorValue = (text: string) => {
  const v = normalizeNumberInput(text) || "1";
  return FACTOR.test(v) && D(v).gt(0) ? v : null;
};
export const extraValue = (text: string) => {
  const raw = text.trim();
  const v = `${raw.startsWith("-") ? "-" : ""}${normalizeNumberInput(raw.replace(/^-/, "")) || "0"}`;
  return SIGNED.test(v) ? v : (evalSum(raw) ?? null);
};
/** The usual height of the waterproofing on the walls; the server takes up to 5 m. */
export const upstandValue = (text: string) => {
  const v = fieldValue("ceilingDrop", text);
  return v !== null && Number(v) <= 5 ? v : null;
};
/** A size of a sheet's row or of an opening: "" when empty, null when it is not a number. */
export const sizeValue = (text: string): string | null => {
  const v = numberOf(text);
  return v === "" || NUMBER.test(v) ? v : null;
};

/** How many openings of one size: one when empty, null when it is not a whole number above zero. */
export const openingCount = (text: string): string | null => {
  const v = numberOf(text) || "1";
  return WHOLE.test(v) && Number(v) >= 1 ? v : null;
};
const isBlankOpening = (o: OpeningForm) => !o.width.trim() && !o.height.trim();
/** An opening as the server takes it, or null while one of its figures is missing or wrong. */
export function openingOf(o: OpeningForm) {
  const [count, width, height] = [openingCount(o.count), sizeValue(o.width), sizeValue(o.height)];
  if (!count || !width || !height || D(width).isZero() || D(height).isZero()) return null;
  return { kind: o.kind, count: Number(count), width, height };
}

/** What the form holds as a room to measure, once; a field that is not a number yet counts as not filled. */
export function sizeOf(r: RoomForm): RoomSize {
  const dim = (f: (typeof DIMENSIONS)[number]) => fieldValue(f, r[f]) || null;
  const size = (f: (typeof SIZES)[number]) => fieldValue(f, r[f]) ?? "0";
  const count = (f: (typeof COUNTS)[number]) => Number(fieldValue(f, r[f]) ?? "0");
  return {
    nameAr: r.nameAr,
    kind: r.kind,
    count: count("count"),
    floors: 1,
    length: dim("length"),
    width: dim("width"),
    height: dim("height"),
    tileHeight: dim("tileHeight"),
    floorArea: dim("floorArea"),
    perimeter: dim("perimeter"),
    ceilingDrop: size("ceilingDrop"),
    doorCount: count("doorCount"),
    doorWidth: size("doorWidth"),
    doorHeight: size("doorHeight"),
    windowCount: count("windowCount"),
    windowWidth: size("windowWidth"),
    windowHeight: size("windowHeight"),
    lightPoints: count("lightPoints"),
    socketPoints: count("socketPoints"),
    waterPoints: count("waterPoints"),
    acUnits: count("acUnits"),
    waterproofHeight: dim("waterproofHeight"),
    wallExtra: extraValue(r.wallExtra) ?? "0",
    openings: r.openings.flatMap((o) => openingOf(o) ?? []),
  };
}

/** A row nobody has typed anything in: left out when saving. */
export const isBlank = (r: RoomForm) =>
  !r.nameAr.trim() && !r.length.trim() && !r.width.trim() && !r.floorArea.trim() && !r.perimeter.trim();

export const gapsOf = (r: RoomForm) => (isBlank(r) ? [] : roomGaps(sizeOf(r)));

/** How many floors a floor stands for (الدور المتكرر), by its name; one that is not here stands for itself. */
export type Floors = Record<string, number>;
export const floorTimes = (floors: Floors, level: string) => floors[level.trim()] ?? 1;
export const floorsValue = (text: string) => {
  const n = text.trim() && openingCount(text);
  return n && Number(n) <= MAX_FLOORS ? Number(n) : null;
};

type Naming = (n: number) => string;
/** The rooms somebody filled, under the names they are saved with. */
const filledRooms = (rooms: RoomForm[], name: Naming) =>
  rooms.filter((r) => !isBlank(r)).map((r, i) => ({ ...r, nameAr: r.nameAr.trim() || name(i + 1) }));
const sizesIn = (rooms: RoomForm[], floors: Floors, name: Naming = () => "") =>
  filledRooms(rooms, name).map((r) => ({ ...sizeOf(r), floors: floorTimes(floors, r.level) }));

export const SUMS = ["FLOOR_AREA", "CEILING_AREA", "WALL_AREA", "SKIRTING"] as const;
/** The four figures people check a take-off by. */
export function sumsOf(rooms: RoomForm[], upstand: string, floors: Floors = {}) {
  const up = upstandValue(upstand) ?? "0";
  const each = sizesIn(rooms, floors).map((r) => measureRoom(r, up));
  return SUMS.map((m) => ({ measure: m, value: each.reduce((a, r) => a.plus(r[m]), D("0")) }));
}

// ───────────── measure sheets ─────────────

export const newRow = (key: string, above?: RowForm): RowForm => ({
  key,
  place: above?.place ?? "",
  label: "",
  deduct: false,
  count: "",
  length: "",
  width: "",
  height: "",
});
export const newSheet = (key: string, unitCode = "m2"): SheetForm => ({
  key,
  id: null,
  nameAr: "",
  unitCode,
  rows: [newRow(`${key}-0`)],
});

const ROW_NUMBERS = ["count", ...SHEET_SIZES] as const;
/** The figures a row shows; a size typed before the unit was changed is out of sight, and counts for nothing. */
const figuresOf = (unitCode: string) => ["count" as const, ...sizesOf(unitCode)];
/** A row without a figure measures nothing: its words alone are not kept. */
export const isBlankRow = (r: RowForm, unitCode: string) => figuresOf(unitCode).every((f) => !r[f].trim());
const filledRows = (s: SheetForm) => s.rows.filter((r) => !isBlankRow(r, s.unitCode));
/** The room a row was measured in: under its floor in one column, or by the words of the row itself. */
export const lastPlace = (r: Pick<RowForm, "place" | "label">) => {
  const said = [r.place, r.label].map((x) => x.split(" · ").at(-1)!.trim());
  return said.find((x) => kindOfName(x) !== "OTHER") ?? said.find(Boolean) ?? "";
};
const rowSize = (r: RowForm): SheetRow => ({
  deduct: r.deduct,
  ...(Object.fromEntries(ROW_NUMBERS.map((f) => [f, sizeValue(r[f]) || null])) as Omit<SheetRow, "deduct">),
});
export const rowTotal = (r: RowForm, unitCode: string) =>
  isBlankRow(r, unitCode) ? null : D(r.deduct ? rowQty(rowSize(r), unitCode).neg() : rowQty(rowSize(r), unitCode));
export const sheetTotal = (s: SheetForm): Decimal => sheetQty(s.rows.map(rowSize), s.unitCode);
/** The total of each sheet that measures something, by its key. */
export const sheetTotals = (sheets: SheetForm[]) =>
  new Map(sheets.filter((s) => filledRows(s).length).map((s) => [s.key, sheetTotal(s)]));

/**
 * Rows copied from a sheet: up to two words (where, what), then the sizes this unit has, then the number. What stands
 * after them (the sheet's own total) is left out: it is worked out here. Null = not a table.
 */
export function pasteRows(sheet: SheetForm, at: number, text: string, key: () => string) {
  const isNumber = (c: string) => c !== "" && NUMBER.test(numberOf(c));
  const table = pastedTable(text, isNumber);
  if (!table) return null;
  const fields = [...sizesOf(sheet.unitCode), "count" as const];
  const rows = table.flatMap((cells) => {
    const firstNumber = cells.findIndex(isNumber);
    if (firstNumber < 0) return [];
    const words = cells.slice(0, firstNumber).filter(Boolean);
    const numbers = cells.slice(firstNumber);
    const row = newRow(key());
    row.label = (words.at(-1) ?? "").slice(0, 300);
    row.place = words.slice(0, -1).join(" · ").slice(0, 120);
    row.deduct = /^\s*(خصم|يخصم)/.test(row.label);
    fields.forEach((f, i) => {
      const v = sizeValue(numbers[i] ?? "");
      if (v) row[f] = v;
    });
    return [row];
  });
  if (!rows.length) return null;
  const rest = sheet.rows.slice(at + 1);
  return { sheet: { ...sheet, rows: [...sheet.rows.slice(0, at), ...rows, ...rest] }, added: rows.length };
}

/** The rules without a sheet that is going away: its lines keep the quantity they have, tied to nothing. */
export const unlinked = (rules: Record<string, RuleForm>, sheet: string): Record<string, RuleForm> =>
  Object.fromEntries(Object.entries(rules).map(([id, r]) => [id, r.sheet === sheet ? NOT_LINKED : r]));

// ───────────── rules ─────────────

/** The quantity a rule gives, or null when it gives none (not linked, nothing to measure, a factor not typed yet). */
export function measuredBy(
  rule: RuleForm,
  sizes: RoomSize[],
  upstand: string,
  unitArea: string | null,
  sheets: Map<string, Decimal> = new Map(),
): string | null {
  const factor = factorValue(rule.factor);
  const extra = extraValue(rule.extra);
  if (!rule.measure || factor === null || extra === null) return null;
  if (
    rule.measure === "SHEET"
      ? !sheets.has(rule.sheet ?? "")
      : rule.measure === "UNIT_AREA"
        ? unitArea === null
        : !sizes.length
  )
    return null;
  return takeoffQty({ ...rule, measure: rule.measure, factor, extra }, sizes, {
    upstand: upstandValue(upstand) ?? "0",
    unitArea,
    sheets,
  }).toString();
}

/**
 * What every line comes to, by its id: null = it keeps the quantity it has. A line measured `before` (`measuredLines`)
 * whose rooms or sheet are gone comes to zero: its quantity was of what is not there any more.
 */
export function quantitiesOf(
  form: Pick<Form, "rooms" | "floors" | "sheets" | "rules" | "upstand">,
  unitArea: string | null,
  before: ReadonlySet<string>,
  roomName?: Naming,
): Record<string, string | null> {
  const [sizes, totals] = [sizesIn(form.rooms, form.floors, roomName), sheetTotals(form.sheets)];
  return Object.fromEntries(
    Object.entries(form.rules).map(([id, r]) => {
      const qty = measuredBy(r, sizes, form.upstand, unitArea, totals);
      const gone = r.measure && !r.manual && factorValue(r.factor) !== null && extraValue(r.extra) !== null;
      return [id, qty ?? (gone && before.has(id) ? "0" : null)];
    }),
  );
}
/** The lines whose quantity the saved take-off gives. */
export function measuredLines(data: TakeoffDto): Set<string> {
  const saved = startForm(data);
  const of = quantitiesOf(saved, data.unitArea, new Set());
  return new Set(Object.keys(of).filter((id) => of[id] !== null && !saved.rules[id]!.manual));
}

export const sameRule = (a: RuleForm, b: RuleForm) =>
  a.measure === b.measure &&
  a.sheet === b.sheet &&
  a.manual === b.manual &&
  a.factor === b.factor &&
  a.extra === b.extra &&
  a.rooms.length === b.rooms.length &&
  a.rooms.every((k) => b.rooms.includes(k)) &&
  a.names.length === b.names.length &&
  a.names.every((n) => b.names.includes(n));

/** Whether a rule asks which rooms: the area of the whole unit and a sheet don't. */
export const isByRooms = ({ measure }: RuleForm) => !!measure && measure !== "UNIT_AREA" && measure !== "SHEET";

/** The names in a rule that no room (`rooms`: what they are called) answers to: that line measures nothing there. */
export const namesNowhere = (rule: RuleForm, rooms: string[]) => {
  if (!isByRooms(rule)) return [];
  const keys = new Set(rooms.map(roomKey));
  return rule.names.filter((n) => !keys.has(roomKey(n)));
};

/** A room got another name: the lines that ask for it by name follow it, unless another room still has the old one. */
export function followRename(form: Form, from: string, to: string): Form {
  const [old, now] = [roomKey(from), to.trim()];
  if (!from.trim() || !now || old === roomKey(now) || form.rooms.some((r) => roomKey(r.nameAr) === old)) return form;
  const rules = Object.entries(form.rules).map(([id, r]) => [
    id,
    r.names.some((n) => roomKey(n) === old) ? { ...r, names: r.names.map((n) => (roomKey(n) === old ? now : n)) } : r,
  ]);
  return { ...form, rules: Object.fromEntries(rules) };
}

/** A rule as it was guessed from the line's words, before there was a sheet or a room to look at. */
const isFirstGuess = (rule: RuleForm, l: { description: string; unitCode: string }, among: Guess | undefined) => {
  const alone = suggestRule(l.description, l.unitCode);
  if (!alone) return false;
  // the floor of "walls and floors" may have been left to a line that is gone since
  const walls = alone.measure === "FLOOR_AND_WALL_TILES" ? [{ ...alone, measure: "WALL_TILES" as const }] : [];
  return [alone, among ?? alone, ...walls].some((guess) => sameRule(rule, { ...NOT_LINKED, ...guess }));
};

/** A measure of the rooms as it is, without waste or a depth of its own. */
const isPlain = (r: RuleForm) =>
  r.measure !== "SHEET" && !r.manual && D(factorValue(r.factor) ?? "0").eq(1) && D(extraValue(r.extra) ?? "1").isZero();

/**
 * Rules for the lines nobody tied to anything yet: a sheet about the same thing, or else the rooms they name. A first
 * guess nobody touched is open too: what a file brings knows better than the line's words. So is a plain measure of
 * the rooms when there is a sheet of that very work: a list of the hidden lights beats the way around the reception.
 * And a line whose sheet is empty is open again: its file calls the list otherwise.
 */
export function suggestionsFor(data: TakeoffDto, form: Form): Record<string, RuleForm> {
  const lines = data.sections.flatMap((s) => s.lines.map((l) => ({ ...l, section: s.titleAr })));
  const filled = sheetTotals(form.sheets);
  const first = suggestRules(lines);
  const isOpen = (l: (typeof lines)[number]) => {
    const rule = form.rules[l.id];
    return !rule?.measure || isFirstGuess(rule, l, first.get(l.id)) || (!!rule.sheet && !filled.has(rule.sheet));
  };
  const asked = lines.filter((l) => isOpen(l) || isPlain(form.rules[l.id]!));
  const used = new Set(Object.values(form.rules).map((r) => r.sheet));
  const rooms = form.rooms.filter((r) => !isBlank(r));
  const sheets = form.sheets
    .filter((s) => !used.has(s.key))
    .map((s) => ({ ...s, rows: filledRows(s) }))
    .filter((s) => s.rows.length)
    .map(({ key, nameAr, unitCode, rows }) => ({
      key,
      nameAr,
      unitCode,
      places: rows.map(lastPlace).filter(Boolean),
    }));
  const bySheet = suggestSheets(asked, sheets, rooms);
  const byWords = suggestRules(lines, rooms);
  const floorsOf = (id: string) => {
    const rule = form.rules[id];
    return rule?.measure === "FLOOR_AREA" || rule?.measure === "FLOOR_AND_WALL_TILES" ? roomsOf(rule, rooms) : [];
  };
  /** Somebody left the walls to this line, and another one measures those floors: they are not paid twice for a guess. */
  const isWallsOnly = (l: (typeof lines)[number], guess: Guess) =>
    form.rules[l.id]?.measure === "WALL_TILES" &&
    guess.measure === "FLOOR_AND_WALL_TILES" &&
    lines.some(
      (x) =>
        x !== l &&
        finishesFloors(x.description, x.unitCode) &&
        floorsOf(x.id).some((r) => roomsOf(guess, rooms).includes(r)),
    );
  return Object.fromEntries(
    asked.flatMap((l) => {
      const sheet = bySheet.get(l.id);
      const words = sheet || !isOpen(l) ? undefined : byWords.get(l.id);
      const guess = words && !isWallsOnly(l, words) ? words : null;
      const rule: RuleForm | null = sheet
        ? { ...NOT_LINKED, measure: "SHEET", sheet }
        : guess
          ? { ...NOT_LINKED, ...guess }
          : null;
      return rule && !sameRule(rule, form.rules[l.id] ?? NOT_LINKED) ? [[l.id, rule] as const] : [];
    }),
  );
}

const THRESHOLDS = /عتب|اعتاب|معابر|رخام|جرانيت/;
/**
 * Where the estimate prices the threshold of the apartment's own door on a line of its own, its row leaves the list of
 * all the thresholds for a list of its own: neither line is then paid for the other's. That door stands in other lists
 * too, as a hole in the walls or a door to be made: it stays there.
 */
export function ownDoorApart(data: TakeoffDto, form: Form, key: () => string): Form {
  const isOwn = (text: string) => OWN_DOOR.test(normalizeArabic(text));
  const ofOwnDoor = (r: RowForm) => !r.deduct && isOwn(`${r.place} ${r.label}`);
  const asks = data.sections
    .flatMap((s) => s.lines.map((l) => ({ ...l, section: s.titleAr })))
    .filter((l) => isOwn(l.description));
  const apart = (s: SheetForm) => `${s.nameAr.trim().slice(0, 100)} — باب الشقة`;
  const mixed = form.sheets.filter(
    (s) => THRESHOLDS.test(normalizeArabic(s.nameAr)) && s.rows.some(ofOwnDoor) && !filledRows(s).every(ofOwnDoor),
  );
  const split = new Set(
    suggestSheets(
      asks,
      mixed.map((s) => ({ key: s.key, nameAr: apart(s), unitCode: s.unitCode, places: [] })),
    ).values(),
  );
  if (!split.size) return form;
  const own = mixed
    .filter((s) => split.has(s.key))
    .map((s) => ({ ...newSheet(key(), s.unitCode), nameAr: apart(s), rows: s.rows.filter(ofOwnDoor), after: s.key }));
  const again = (s: SheetForm) => own.find((x) => x.nameAr === s.nameAr.trim() && x.unitCode === s.unitCode);
  // read again, or into a copy: the list its line is tied to is there already
  const had = new Set(form.sheets.flatMap((s) => again(s)?.nameAr ?? []));
  return {
    ...form,
    sheets: form.sheets.flatMap((s) => [
      {
        ...s,
        rows: again(s)?.rows ?? (split.has(s.key) ? s.rows.filter((r) => !ofOwnDoor(r)) : s.rows),
      },
      ...own.filter((x) => x.after === s.key && !had.has(x.nameAr)).map(({ after: _, ...x }) => x),
    ]),
  };
}

// ───────────── the whole form ─────────────

export interface Form {
  rooms: RoomForm[];
  floors: Floors;
  sheets: SheetForm[];
  rules: Record<string, RuleForm>;
  upstand: string;
}

const on = (form: Form, level: string) => form.rooms.filter((r) => r.level.trim() === level).length;
/** The rooms of each floor together, in the order the floors are first met. */
export function byFloor(rooms: RoomForm[]) {
  const levels = [...new Set(rooms.map((r) => r.level.trim()))];
  return levels.flatMap((l) => rooms.filter((r) => r.level.trim() === l));
}
/** The floors once one is stood on that counts `times`; where rooms stand already, it counts as it did. */
const opened = (form: Form, level: string, times: number): Floors =>
  on(form, level) ? form.floors : { ...form.floors, [level]: times };

/** A floor under another name, with all its rooms and its number. */
export function renameFloor(form: Form, from: string, name: string): Form {
  const to = name.trim();
  if (!to || to === from) return form;
  return {
    ...form,
    rooms: byFloor(form.rooms.map((r) => (r.level.trim() === from ? { ...r, level: to } : r))),
    floors: opened(form, to, floorTimes(form.floors, from)),
  };
}

/**
 * A room as it is now. On another floor it stands last and counts as often as that floor does; a new floor counts once
 * and stands where the room was, or after its old floor when it stood in the middle of it. Alone on its floor it was
 * the whole of it, so the floor is what got another name.
 */
export function withRoom(form: Form, now: RoomForm): Form {
  const at = form.rooms.findIndex((r) => r.key === now.key);
  const from = form.rooms[at]?.level.trim() ?? "";
  const to = now.level.trim();
  if (from === to) return { ...form, rooms: form.rooms.map((r) => (r.key === now.key ? now : r)) };
  const others = form.rooms.filter((r) => r.key !== now.key);
  const levels = others.map((r) => r.level.trim());
  const place = levels.includes(to)
    ? levels.lastIndexOf(to) + 1
    : levels[at - 1] === from && levels[at] === from
      ? levels.lastIndexOf(from) + 1
      : at;
  const times = to && !levels.includes(from) ? floorTimes(form.floors, from) : 1;
  return {
    ...form,
    rooms: [...others.slice(0, place), now, ...others.slice(place)],
    floors: opened(form, to, times),
  };
}

/** Fields shown only when a room is unfolded. */
const FOLDED = ALL_NUMBERS.filter((f) => !["length", "width", "height", "doorCount", "windowCount"].includes(f));
const badOpening = (o: OpeningForm) => !isBlankOpening(o) && !openingOf(o);
export const foldedInvalid = (r: RoomForm) =>
  FOLDED.some((f) => fieldValue(f, r[f]) === null) || r.openings.some(badOpening);
const badRow = (s: SheetForm) => s.rows.findIndex((r) => figuresOf(s.unitCode).some((f) => sizeValue(r[f]) === null));
/** The sheets somebody filled or named, and the ones a line waits for. */
function keptSheets(form: Form) {
  const awaited = new Set(Object.values(form.rules).map((r) => r.sheet));
  return form.sheets.filter((s) => s.nameAr.trim() || filledRows(s).length || awaited.has(s.key));
}

/** What a cell takes, said when what is typed in it won't do (`estimates.takeoff.wrong`). */
export const WANTS = ["number", "whole", "times", "upstand", "factor", "opening"] as const;
export type Wants = (typeof WANTS)[number];
export const wantsOf = (f: NumberField): Wants =>
  isCount(f) ? "whole" : f === "waterproofHeight" ? "upstand" : "number";

/** What a room with something typed in it that is not a number wants; null when all is well. */
export function wrongIn(r: RoomForm): Wants | null {
  if (isBlank(r)) return null;
  const f = ALL_NUMBERS.find((x) => fieldValue(x, r[x]) === null);
  return f ? wantsOf(f) : r.openings.some(badOpening) ? "opening" : null;
}

/** Where the first value is that keeps the page from being saved, and what is wanted there. */
export function invalidAt({ rooms, sheets, rules, upstand }: Form) {
  if (upstandValue(upstand) === null) return { in: "upstand" as const, why: "upstand" as const };
  const room = rooms.findIndex((r) => wrongIn(r));
  if (room >= 0) return { in: "room" as const, index: room, why: wrongIn(rooms[room]!)! };
  const sheet = sheets.findIndex((s) => badRow(s) >= 0);
  if (sheet >= 0) return { in: "sheet" as const, index: sheet, row: badRow(sheets[sheet]!), why: "number" as const };
  const line = Object.entries(rules).find(([, r]) => factorValue(r.factor) === null || extraValue(r.extra) === null);
  if (!line) return null;
  return { in: "line" as const, id: line[0], why: factorValue(line[1].factor) === null ? "factor" : "number" } as const;
}

export const startForm = (data: TakeoffDto): Form => ({
  rooms: data.rooms.length || !data.editable ? roomForms(data.rooms) : [newRoom("first")],
  floors: Object.fromEntries(data.rooms.filter((r) => r.floors > 1).map((r) => [r.level ?? "", r.floors])),
  sheets: sheetForms(data.sheets),
  rules: ruleForms(data),
  upstand: data.waterproofUpstand,
});

const baseOf = (data: TakeoffDto) => JSON.stringify([data.rooms, data.sheets, data.waterproofUpstand]);

/** Typed work kept in the browser tab until it is saved, so leaving the page loses nothing. */
export function toDraft(data: TakeoffDto, form: Form): string {
  const saved = ruleForms(data);
  const rules = Object.entries(form.rules).filter(([id, r]) => !saved[id] || !sameRule(saved[id], r));
  return JSON.stringify({ ...form, base: baseOf(data), rules: Object.fromEntries(rules) });
}
/** The kept work on top of what the server holds now; null when there is none, or what is measured changed meanwhile. */
export function fromDraft(data: TakeoffDto, text: string | null): Form | null {
  if (!text || !data.editable) return null;
  try {
    const d = JSON.parse(text) as Form & { base: string };
    if (d.base !== baseOf(data) || !Array.isArray(d.rooms) || !Array.isArray(d.sheets)) return null;
    const rules = ruleForms(data);
    // a line removed since is left out; one whose rule was not touched shows the server's
    for (const id of Object.keys(rules)) if (d.rules[id]) rules[id] = { ...rules[id]!, ...d.rules[id] };
    return {
      rooms: d.rooms.map((r) => ({ ...newRoom(r.key), ...r })),
      floors: d.floors ?? {},
      sheets: d.sheets,
      rules,
      upstand: d.upstand,
    };
  } catch {
    return null;
  }
}

/** The form as `saveTakeoff` takes it, or null while something typed is not a number. */
export function toInput(form: Form, saved: Record<string, RuleForm>, name: { room: Naming; sheet: Naming }) {
  if (invalidAt(form)) return null;
  const rooms = filledRooms(form.rooms, name.room).map((r) => ({
    nameAr: r.nameAr,
    level: r.level.trim() || null,
    floors: floorTimes(form.floors, r.level),
    kind: r.kind,
    ...(Object.fromEntries(ALL_NUMBERS.map((f) => [f, fieldValue(f, r[f])!])) as Record<NumberField, string>),
    openings: r.openings.flatMap((o) => openingOf(o) ?? []),
  }));
  const sheets = keptSheets(form).map((s, i) => ({
    key: s.key,
    id: s.id,
    nameAr: s.nameAr.trim() || name.sheet(i + 1),
    unitCode: s.unitCode,
    rows: filledRows(s).map((r) => ({
      place: r.place.trim() || null,
      label: r.label.trim() || null,
      deduct: r.deduct,
      ...(Object.fromEntries(
        ROW_NUMBERS.map((f) => [f, figuresOf(s.unitCode).includes(f) ? sizeValue(r[f])! : ""]),
      ) as Record<Size | "count", string>),
    })),
  }));
  const rules = Object.entries(form.rules)
    .filter(([lineId, r]) => !saved[lineId] || !sameRule(saved[lineId], r))
    .map(([lineId, r]) => ({
      lineId,
      measure: r.measure,
      sheet: r.sheet,
      rooms: r.rooms,
      names: r.names,
      factor: factorValue(r.factor)!,
      extra: extraValue(r.extra)!,
      manual: r.manual,
    }));
  return { waterproofUpstand: upstandValue(form.upstand)!, rooms, sheets, rules };
}

/** Typed by a person over what a line measures, or beside it: for the apartment that is measured here. */
export const isByHand = (r: RuleForm) => !!r.measure && (r.manual || extraValue(r.extra) !== "0");

/**
 * What a take-off file holds, in the form. Added: its rooms after the ones there, and each of its sheets in place of
 * the rows of the sheet with that name and unit, so a file read again corrects itself. Replacing: another apartment —
 * nothing of the first one stays, also where the file has none of its kind; its sheets are left empty, still tied to
 * their lines, and the lines follow what they measure again.
 */
export function mergeImport(
  form: Form,
  file: Pick<TakeoffFile, "rooms" | "sheets">,
  key: () => string,
  replace = false,
): Form {
  const had = replace ? [] : form.rooms.filter((r) => !isBlank(r));
  const same = (r: { level: string | null; nameAr: string }) => `${(r.level ?? "").trim()}|${roomKey(r.nameAr)}`;
  // two rooms of one name are two rooms: the first in the file is the first here
  const again = had.map((room) => ({ room, name: same(room) }));
  const read = file.rooms.map((r): RoomForm => {
    const name = same(r);
    const at = again.findIndex((x) => x.name === name);
    const before = at < 0 ? undefined : again.splice(at, 1)[0]!.room;
    return {
      ...newRoom(key()),
      ...before,
      nameAr: r.nameAr,
      level: r.level ?? "",
      kind: before?.kind ?? r.kind,
      kindPicked: before?.kindPicked ?? false,
      length: r.length ?? "",
      width: r.width ?? "",
      height: r.height ?? "",
      floorArea: r.floorArea ?? "",
      perimeter: r.perimeter ?? "",
      wallExtra: r.wallExtra,
      doorCount: "0",
      windowCount: "0",
      openings: r.openings.map((o) => ({ ...o, key: key(), count: String(o.count) })),
    };
  });
  const names = new Set(file.rooms.map(same));
  const sheets = keptSheets(form).map((s) => (replace ? { ...s, rows: [] } : s));
  for (const s of file.sheets) {
    const rows = s.rows.map((r): RowForm => ({
      key: key(),
      place: r.place ?? "",
      label: r.label ?? "",
      deduct: r.deduct,
      count: r.count ?? "",
      length: r.length ?? "",
      width: r.width ?? "",
      height: r.height ?? "",
    }));
    const at = sheets.findIndex((x) => x.nameAr.trim() === s.nameAr && x.unitCode === s.unitCode);
    if (at >= 0) sheets[at] = { ...sheets[at]!, rows };
    else sheets.push({ key: key(), id: null, nameAr: s.nameAr, unitCode: s.unitCode, rows });
  }
  const rooms = byFloor([...had.filter((r) => !names.has(same(r))), ...read]);
  const floors = Object.entries(form.floors).filter(([level]) => had.some((r) => r.level.trim() === level));
  const measuredAgain = (r: RuleForm) => (isByHand(r) ? { ...r, manual: false, extra: "0" } : r);
  return {
    ...form,
    rooms: rooms.length ? rooms : [newRoom(key())],
    floors: Object.fromEntries(floors),
    sheets,
    rules: replace
      ? Object.fromEntries(Object.entries(form.rules).map(([id, r]) => [id, measuredAgain(r)]))
      : form.rules,
  };
}
/** Something is typed that a file read now would stand beside. */
export const holdsWork = (form: Form) =>
  form.rooms.some((r) => !isBlank(r)) || form.sheets.some((s) => filledRows(s).length);
