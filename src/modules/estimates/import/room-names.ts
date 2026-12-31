/**
 * Rooms as they are named on a drawing in English ("Master Bedroom", "main toilt", "balacony living") → the Arabic
 * name the estimate prints. Only when every word is understood; any other name stays as it was written.
 */
const WORDS: [RegExp, string][] = [
  [/^(balcon|balacon|terrac)/, "BALCONY"],
  [/^(toil|bath|wc$|powder)/, "BATH"],
  [/^(kitch|kich)/, "KITCHEN"],
  [/^dress/, "DRESSING"],
  [/^(bed|room|rooms$)/, "ROOM"],
  [/^recep/, "الريسبشن"],
  [/^living/, "المعيشة"],
  [/^dining/, "السفرة"],
  [/^(lobb|corridor|hall)/, "اللوبي"],
  [/^(entrance|foyer)/, "المدخل"],
  [/^laundry/, "الغسيل"],
  [/^stair/, "السلم"],
  [/^master/, "الماستر"],
  [/^(kid|child)/, "الأطفال"],
  [/^boy/, "الأولاد"],
  [/^girl/, "البنات"],
  [/^guest/, "الضيوف"],
  [/^(office|study)/, "المكتب"],
  [/^main$/, "MAIN"],
  [/^\d{1,2}$/, "NUMBER"],
];
/** What the room is: alone, and before the words that say whose or which it is. */
const HEADS: [string, string, string][] = [
  ["BALCONY", "بلكونة", "بلكونة"],
  ["BATH", "حمام", "حمام"],
  ["DRESSING", "دريسنج", "دريسنج"],
  ["KITCHEN", "المطبخ", "مطبخ"],
  ["ROOM", "غرفة نوم", "غرفة"],
];

export function arabicRoomName(name: string): string {
  const plain = name.replace(/\s+/g, " ").trim();
  if (!/[a-z]/i.test(plain) || /[\u0600-\u06FF]/.test(plain)) return plain;
  const words = plain
    .toLowerCase()
    .replace(/([a-z])(\d)/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    // "kidsroom", "masterbedroom", "bathroom"
    .flatMap((w) =>
      /^(kids?|master|guest|living|dining|main)(bed)?room$/.test(w) ? [w.replace(/(bed)?room$/, ""), "room"] : [w],
    );
  const read = words.map((w) => WORDS.find(([re]) => re.test(w))?.[1]);
  if (!read.length || read.includes(undefined)) return plain;
  const number = words.filter((_, i) => read[i] === "NUMBER").join(" ");
  const which = [...new Set(read)].filter((x): x is string => !!x && /[\u0600-\u06FF]/.test(x));
  const head = HEADS.find(([key]) => read.includes(key));
  let out: string;
  if (!head) out = which.join(" ");
  else if (read.includes("MAIN")) out = head[0] === "BATH" ? "الحمام الرئيسي" : `${head[2]} رئيسية`;
  else out = which.length ? `${head[2]} ${which.join(" ")}` : head[1];
  // "living" is a room of its own; "reception", "lobby" and "kitchen" say it all
  if (!head && out === "المعيشة") out = "غرفة المعيشة";
  if (head?.[0] === "ROOM" && which.length === 1 && ["الريسبشن", "اللوبي", "المدخل"].includes(which[0]!))
    out = which[0]!;
  return out ? `${out}${number ? ` ${number}` : ""}` : plain;
}
