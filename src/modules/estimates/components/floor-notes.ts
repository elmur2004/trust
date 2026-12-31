/**
 * Whose floors the lines measure that finish one: tiles, parquet, marble. A floor two of them hold is paid twice; one a
 * line promises by its words and none holds is not paid at all. Both happen easily when a bathroom has a line of its own.
 */
import { D } from "@/lib/money";
import { roomKey } from "../room-words";
import { finishesFloors, sameHalf, suggestRule, tilesOf } from "../suggest";
import { roomsOf } from "../takeoff";
import type { TakeoffDto } from "../work-repo";
import { isBlank, lastPlace, type Form, type RuleForm } from "./takeoff-model";

export interface FloorNote {
  /** Here and in another line; in another line, so this one has the walls alone; in no line. */
  is: "twice" | "elsewhere" | "nowhere";
  rooms: string[];
}
type Line = TakeoffDto["sections"][number]["lines"][number];

/** What to say of the lines of floors and tiles, by their ids, and the rooms whose floor no line finishes at all. */
export function floorNotes(data: TakeoffDto, form: Form): { lines: Map<string, FloorNote>; bare: string[] } {
  const rooms = form.rooms.filter((r) => !isBlank(r) && r.nameAr.trim());
  const names = (of: typeof rooms) => [...new Set(of.map((r) => r.nameAr.trim()))];
  const measures = (rule: RuleForm) => !!rule.measure && !rule.manual;

  /** The rooms whose floor is in a line's quantity: by its rule, or by its words where the quantity was typed. */
  const floorsOf = (l: Line, rule: RuleForm, promised: boolean) => {
    if (!measures(rule)) {
      const words = promised ? suggestRule(l.description, l.unitCode, rooms) : null;
      return words && (words.rooms.length || words.names.length) ? roomsOf(words, rooms) : [];
    }
    if (rule.measure === "FLOOR_AREA" || rule.measure === "FLOOR_AND_WALL_TILES") return roomsOf(rule, rooms);
    if (!promised) return [];
    if (rule.measure === "UNIT_AREA") return rooms;
    const sheet = rule.measure === "SHEET" ? form.sheets.find((s) => s.key === rule.sheet) : undefined;
    const places = new Set(sheet?.rows.map((r) => roomKey(lastPlace(r))));
    return rooms.filter((r) => places.has(roomKey(r.nameAr)));
  };

  const finished = data.sections
    .flatMap((s) => s.lines)
    .flatMap((l) => {
      const [tiles, rule] = [tilesOf(l.description, l.unitCode), form.rules[l.id]];
      const promised = finishesFloors(l.description, l.unitCode);
      // a line without a quantity yet holds nothing
      if ((!tiles && !promised) || !rule || (!measures(rule) && D(l.qty).isZero())) return [];
      const floors = floorsOf(l, rule, promised);
      const unsaid = promised && !floors.length && (!measures(rule) || rule.measure === "SHEET");
      return [{ id: l.id, description: l.description, promised, rule, floors, unsaid }];
    });
  const notes = new Map<string, FloorNote>();
  for (const l of finished) {
    if (!measures(l.rule)) continue;
    const others = finished.filter((x) => x !== l && sameHalf(x.description, l.description));
    const held = (r: (typeof rooms)[number]) => others.some((x) => x.floors.includes(r));
    const twice = l.floors.filter(held);
    if (twice.length) {
      notes.set(l.id, { is: "twice", rooms: names(twice) });
      continue;
    }
    if (l.rule.measure !== "WALL_TILES" || !l.promised) continue;
    const own = roomsOf(l.rule, rooms);
    const missing = own.filter((r) => !held(r));
    if (own.length && !missing.length) notes.set(l.id, { is: "elsewhere", rooms: names(own) });
    // a typed quantity that names no rooms may well hold it
    else if (missing.length && !others.some((x) => x.unsaid)) notes.set(l.id, { is: "nowhere", rooms: names(missing) });
  }
  // an estimate that measures no floors, or doesn't say whose, leaves nothing to compare with
  const knows = finished.some((l) => measures(l.rule) && l.floors.length) && !finished.some((l) => l.unsaid);
  const bare = knows ? rooms.filter((r) => !finished.some((l) => l.floors.includes(r))) : [];
  return { lines: notes, bare: names(bare) };
}
