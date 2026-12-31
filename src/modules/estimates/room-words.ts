/** What words say about rooms: the kind a name means, which room of that kind, and the rooms an item is meant for. */
import { normalizeArabic } from "@/lib/arabic";
import { remembered } from "@/lib/remembered";
import type { RoomKind } from "./takeoff";

/** How rooms are called on drawings and in offices. */
const NAME_WORDS: [RoomKind, string[]][] = [
  ["OFFICE", ["مكتب"]],
  ["BATHROOM", ["حمام", "تواليت", "دوره مياه", "دورات مياه"]],
  ["KITCHEN", ["مطبخ", "اوفيس"]],
  ["BALCONY", ["بلكون", "تراس", "تيراس", "شرفه"]],
  ["RECEPTION", ["ريسبشن", "ريسيبشن", "رسيبشن", "صاله", "استقبال", "سفره", "صالون"]],
  // the living room is finished like the bedrooms: parquet, skirting, its own door
  ["BEDROOM", ["غرف", "اوض", "نوم", "معيشه", "ليفنج", "ليفينج", "ملابس", "دريسنج", "دريسينج"]],
  ["CORRIDOR", ["طرق", "مدخل", "ممر", "لوبي"]],
];
const NAME_ENGLISH: [RoomKind, RegExp][] = [
  ["OFFICE", /\b(office|study)\b/],
  ["BATHROOM", /\b(bath|bathroom|toilet|wc|w\.c|powder)\b/],
  ["KITCHEN", /\b(kitchen|kitchenette|pantry)\b/],
  ["BALCONY", /\b(balcony|terrace)\b/],
  ["RECEPTION", /\b(reception|dining|salon|saloon)\b/],
  ["BEDROOM", /\b(bed|bedroom|living|master|dressing|closet)\b/],
  ["CORRIDOR", /\b(corridor|lobby|entrance|foyer|hallway)\b/],
];

/** The apartment's own door is no room's (the text already normalised). */
export const OWN_DOOR = /باب (ال)?(شقه|وحده)/;

/** The kind a room's name says ("حمام الضيوف", "Guest bath" → BATHROOM). */
export const kindOfName = remembered((name: string): RoomKind => {
  const t = normalizeArabic(name);
  const latin = name.toLowerCase();
  return (
    NAME_WORDS.find(([, words]) => words.some((w) => t.includes(w)))?.[0] ??
    NAME_ENGLISH.find(([, words]) => words.test(latin))?.[0] ??
    "OTHER"
  );
});

/** One word for the ways a room is told by: as it is spelled, and as it stands on English drawings. */
const SAME_WORD: Record<string, string> = {
  ماستير: "ماستر",
  ليفنج: "معيش",
  ليفينج: "معيش",
  master: "ماستر",
  main: "رييسي",
  guest: "ضيوف",
  guests: "ضيوف",
  kids: "اطفال",
  children: "اطفال",
  living: "معيش",
  dining: "سفر",
  salon: "صالون",
  saloon: "صالون",
};
/** Words without "ال", what is joined before them and the feminine ending: "للحمامات الرئيسية" → "حمامات", "رييسي". */
const wordsOf = remembered((text: string) =>
  normalizeArabic(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => {
      const bare = w.replace(/^([وبف]?ا?ال|و?لل)(?=.{2})/, "").replace(/(?<=.{2})ه$/, "");
      return SAME_WORD[bare] ?? bare;
    }),
);
/** Words that say what a room is and not which one, whatever its kind. */
const ANY_ROOM = /^(غرف|اوض|نوم|room|rooms|bed|bedroom)$/;
/** And the ones of a kind: what such a room is called, each noun with its spellings, the most telling first. */
const NOUN: Partial<Record<RoomKind, [string, RegExp][]>> = {
  BATHROOM: [
    ["تواليت", /^(تواليت|toilet|wc|w|c)/],
    ["حمام", /^(حمام|دور|دورات|ميا|bath)/],
  ],
  KITCHEN: [["مطبخ", /^(مطبخ|kitchen)/]],
  BALCONY: [
    ["تراس", /^(تراس|تيراس|terrace)/],
    ["بلكون", /^(بلكون|شرف|balcony)/],
  ],
  RECEPTION: [
    ["ريسبشن", /^(ريسبشن|ريسيبشن|رسيبشن|استقبال|reception)/],
    ["صال", /^صال$/],
  ],
  CORRIDOR: [
    ["مدخل", /^(مدخل|entrance|foyer|شق$)/],
    ["لوبي", /^(لوبي|lobby)/],
    ["طرق", /^(طرق|ممر|corridor|hallway)/],
  ],
  OFFICE: [["مكتب", /^(مكتب|office|study)/]],
};
/** Which room of its kind a name means: "حمام غرفة الماستر" → ["ماستر"], "المطبخ" → []. */
const whichOf = (name: string, kind: RoomKind) =>
  wordsOf(name).filter((w) => !ANY_ROOM.test(w) && !NOUN[kind]?.some(([, re]) => re.test(w)));

/** These are told apart by what they are called: an entrance is no corridor, the lounge is not the reception. */
const CALLED: RoomKind[] = ["RECEPTION", "CORRIDOR"];
/** A dining room is one, in a lounge or not. */
const BY_ITSELF = /^(سفر|صالون)/;

/** One key for every way of writing a room's name: "الحمام الرئيسي" and "حمام رئيسى" are one room. */
export const roomKey = remembered((name: string) => {
  const kind = kindOfName(name);
  const which = whichOf(name, kind).sort();
  const noun = NOUN[kind]?.find(([, re]) => wordsOf(name).some((w) => re.test(w)))?.[0] ?? "";
  const called = !which.length || (CALLED.includes(kind) && !which.some((w) => BY_ITSELF.test(w)));
  return `${kind}:${[...(called && noun ? [noun] : []), ...which].join(" ")}`;
});

// ───────────── the rooms an item is meant for ─────────────

const PLACE_WORDS: [RoomKind, string[]][] = [
  ["BATHROOM", ["حمام", "تواليت"]],
  ["KITCHEN", ["مطبخ"]],
  ["BALCONY", ["بلكون", "تراس"]],
  ["RECEPTION", ["ريسبشن", "ريسيبشن", "رسيبشن", "صاله", "استقبال"]],
  ["BEDROOM", ["غرف", "نوم", "معيشه", "ليفنج"]],
  ["CORRIDOR", ["طرق", "مدخل", "ممر", "لوبي"]],
];
const PLACE = new RegExp(PLACE_WORDS.flatMap(([, words]) => words).join("|"), "g");
/** "حمام غرفة الماستر" is a bathroom, "بلكونة الريسبشن" a balcony: the room named second only says which. */
const WHOSE = /(حمام|بلكون[^ ]*) (ال)?(غرفه|ريسبشن|ريسيبشن|رسيبشن|معيشه|ليفنج|نوم)/g;
/** The words offices tell rooms of a kind apart by, for when the rooms themselves are not entered yet. */
const WHICH: [string, string][] = [
  ["ماستر", "الماستر"],
  ["رييسي", "الرئيسي"],
  ["اطفال", "الأطفال"],
  ["ضيوف", "الضيوف"],
  ["معيش", "المعيشة"],
  ["اولاد", "الأولاد"],
  ["بنات", "البنات"],
];
const NOUNS: Partial<Record<RoomKind, string>> = { BATHROOM: "حمام", BEDROOM: "غرفة", BALCONY: "بلكونة" };
/** Two names offices give one room: the guests' bathroom is the main one, the main bedroom the master's. */
const ALSO: Partial<Record<RoomKind, [string, string]>> = {
  BATHROOM: ["رييسي", "ضيوف"],
  BEDROOM: ["رييسي", "ماستر"],
};

export interface NamedRoom {
  nameAr?: string;
  kind: RoomKind;
}
/** The apartment's rooms of a kind that these words tell from the others. */
const roomsCalled = (kind: RoomKind, words: string[], rooms: NamedRoom[] = []) =>
  rooms.flatMap((r) => {
    const which = r.kind === kind && r.nameAr ? whichOf(r.nameAr, kind).filter((w) => !/^\d+$/.test(w)) : [];
    return which.length && which.every((w) => words.includes(w)) ? [r.nameAr!] : [];
  });
/**
 * The rooms a text (already normalised) names: whole kinds ("الحمامات والمطبخ"), or rooms by their names when it says
 * which ("حمام الماستر"). One the apartment doesn't have, or all of them before there are rooms, keeps its usual name:
 * a line for the guests' bathroom is never measured from every bathroom.
 */
export function placesIn(text: string, rooms?: NamedRoom[]): { kinds: RoomKind[]; names: string[] } {
  const t = text.replace(WHOSE, (_, room: string, __, whose: string) =>
    /غرف|نوم/.test(whose) ? room : `${room} ${whose}`,
  );
  const found = [...t.matchAll(PLACE)].map((m) => m.index);
  const said = new Map<RoomKind, string[]>();
  let of: RoomKind | null = null;
  found.forEach((from, i) => {
    const words = t.slice(from, found[i + 1]);
    const own = PLACE_WORDS.find(([, xs]) => xs.some((x) => words.startsWith(x)))![0];
    // the second name in "بلكونه الريسبشن" belongs to the balcony before it
    const now: RoomKind = of && /^(حمام|بلكون)[^ ]* (ال)?$/.test(t.slice(found[i - 1], from)) ? of : own;
    of = now;
    said.set(now, [...(said.get(now) ?? []), ...wordsOf(words)]);
  });
  const kinds: RoomKind[] = [];
  const names = new Map<string, string>();
  for (const [kind] of PLACE_WORDS) {
    const words = said.get(kind);
    if (!words) continue;
    const own = roomsCalled(kind, words, rooms);
    for (const [word, ar] of NOUNS[kind] ? WHICH : []) {
      if (!words.includes(word) || own.some((name) => whichOf(name, kind).includes(word))) continue;
      const also = ALSO[kind]?.includes(word) ? roomsCalled(kind, ALSO[kind], rooms) : [];
      const usual = word === "رييسي" && kind === "BATHROOM" ? "الحمام الرئيسي" : `${NOUNS[kind]} ${ar}`;
      own.push(...(also.length ? also : [usual]));
    }
    if (own.length) for (const name of own) names.set(roomKey(name), name);
    else kinds.push(kind);
  }
  return { kinds, names: [...names.values()] };
}
