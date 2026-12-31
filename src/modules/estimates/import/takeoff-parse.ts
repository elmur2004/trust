/**
 * A take-off workbook an office keeps (كشوف الحصر) → rooms and measure sheets. Every quantity is worked out again
 * from its sizes, and whatever the file says otherwise is listed for the user to look at, as is what was read once
 * because it stood there twice. Nothing is written here: the take-off page shows what was read, to correct and save.
 */
import { D, sum, ZERO, type Decimal } from "@/lib/money";
import type { SheetRows } from "./parse";
import { OWN_DOOR } from "../room-words";
import { arabicRoomName } from "./room-names";
import {
  alone,
  figure,
  isSumOf,
  join,
  levelOf,
  measuredRow,
  MONEY,
  near,
  NOT_MEASURED,
  overOf,
  rowOf,
  some,
  spaced,
  str,
  SUMMARY,
  TAKEN_AWAY,
  text,
  tidy,
  totalOf,
  tradeOf,
  unitFor,
  unitOf,
  type FileRow,
  type TypedOver,
} from "./takeoff-rows";
import {
  at,
  isHeading,
  isQuantity,
  isSize,
  plain,
  QUANTITIES,
  tablesOf,
  titleOf,
  type Head,
  type Quantity,
  type Table,
} from "./takeoff-tables";
import { blocksOf, roomOf, type FileRoom } from "./takeoff-walls";

export interface FileSheet {
  nameAr: string;
  unitCode: string;
  rows: FileRow[];
}
export interface TakeoffFile {
  rooms: FileRoom[];
  sheets: FileSheet[];
  /** Where the file doesn't add up, and which figure was taken: a total is added up again, a row typed over stays. */
  checks: Check[];
  /** Figures under the total of a list that belong to no floor: not read, and said. */
  left: { tab: string; what: string; file: string }[];
  /** Tabs nothing was read from. */
  skipped: { tab: string; hidden: boolean }[];
  /** Tabs with rooms or a list that was read before, with the same figures: counted once. */
  repeated: string[];
}
interface Check {
  tab: string;
  /** The list or the floor, and with FILE where its rows are. */
  what: string;
  places?: string[];
  file: string;
  ours: string;
  taken: "OURS" | "FILE";
}
/** A list whose rows are doors says how many there are too; the apartment's own is priced by itself. */
const DOORS_LISTED = "عدد الأبواب الداخلية";
/** What is done to a door, or lies under it, is not a list of the doors themselves. */
const ON_DOORS = /دهان|نقاش|رخام|جرانيت|عتب|اعتاب|معابر/;

interface Kinds {
  level: string | null;
  place: string | null;
  sizes: (Decimal | null)[];
  count: Decimal | null;
  written: Decimal;
}

/** One tab: its tables in order, and what was read from them. */
class Tab {
  readonly rooms: FileRoom[] = [];
  readonly sheets: FileSheet[] = [];
  readonly checks: Check[] = [];
  readonly left: TakeoffFile["left"] = [];
  /** Something here was read before, with the same figures. */
  repeated = false;
  readonly name: string;
  /** The building or the flat its name says. */
  readonly unit: string | null;
  private readonly base: string;
  private readonly known: FileRoom[];
  private readonly tables: Table[];
  private level: string | null;
  private readonly done: { t: Table; title: string; text: string }[] = [];

  constructor(
    name: string,
    private readonly rows: string[][],
    /** The rooms of the tabs before this one, but for those of another building or flat. */
    known: (unit: string | null) => FileRoom[],
  ) {
    this.name = name.replace(/[\s.]+/g, " ").trim();
    this.base = /^(sheet|ورق[ةه])?\s*\d*$/i.test(this.name) ? "" : this.name;
    this.level = levelOf(this.name);
    this.unit = unitOf(this.name);
    this.known = known(this.unit);
    this.tables = tablesOf(rows);
    for (const t of this.tables) this.read(t);
  }

  private nameOf(...parts: string[]) {
    const words = [this.base, ...parts].map(spaced).filter(Boolean);
    return [...new Set(words)].join(" — ").slice(0, 120) || this.name;
  }
  /** `ours`: what the rows of the total come to, and all the rows above it: a total may be of the one or the other. */
  private check(what: string, file: Decimal | null, ...ours: Decimal[]): Check[] {
    if (!some(file) || ours.some((x) => near(file, x))) return [];
    const own = ours.reduce((a, x) => (file.minus(x).abs().lt(file.minus(a).abs()) ? x : a));
    return [{ tab: this.name, what, file: text(file), ours: text(own), taken: "OURS" }];
  }
  /**
   * The same table drawn beside the first (its quantities, then the same with their prices) is one measuring; under
   * it, it is more of the building, unless its title says the same rooms are measured there for another trade.
   */
  private isCopy(t: Table, title: string, text: string) {
    const copy = this.done.some((x) => {
      if (x.text !== text) return false;
      const [now, before] = [tradeOf(title), tradeOf(x.title)];
      return x.t.to < t.from || t.to < x.t.from || (now >= 0 && now !== before);
    });
    this.done.push({ t, title, text });
    if (copy) this.repeated = true;
    return copy;
  }
  /** `on`: the sheet goes on in another table (the next floor). False when these rows were read before. */
  private add(t: Table, nameAr: string, unitCode: string, rows: FileRow[], on = false, over?: TypedOver) {
    if (!rows.length) return false;
    // the names beside a repeated list may be spelled otherwise; of one row alone they are what tells
    const figures = rows.map((r) => [r.deduct, r.count, r.length, r.width, r.height]);
    const words = rows.length > 1 ? this.level : [plain(rows[0]!.place ?? ""), plain(rows[0]!.label ?? "")];
    if (this.isCopy(t, "", JSON.stringify([on ? plain(nameAr) : "", unitCode, words, figures]))) return false;
    if (over)
      this.checks.push({
        tab: this.name,
        what: nameAr,
        places: [...new Set(over.places.filter(Boolean))],
        file: text(over.file),
        ours: text(over.ours),
        taken: "FILE",
      });
    const before = this.sheets.find((s) => plain(s.nameAr) === plain(nameAr) && s.unitCode === unitCode);
    if (before && on) before.rows.push(...rows);
    else {
      let [own, n] = [nameAr, 2];
      while (this.sheets.some((s) => s.nameAr === own)) own = `${nameAr} (${n++})`;
      this.sheets.push({ nameAr: own, unitCode, rows });
    }
    return true;
  }
  /** The row that sums a table up. */
  private isTotal(r: string[], t: Table) {
    return r.slice(Math.max(0, t.from - 1), t.to + 2).some((x) => SUMMARY.test(plain(x ?? "")));
  }
  /** The floor a total is of: "اجمالي الدور الاول" → "الدور الاول". */
  private floorOf(r: string[], t: Table) {
    const said = r.slice(Math.max(0, t.from - 1), t.to + 2).find((x) => SUMMARY.test(plain(x ?? "")));
    return said ? levelOf(said.replace(/^\s*\S+\s+/, "")) : null;
  }
  /**
   * Under a total: does the table go on with the next floor, or is the rest the money of it? A row goes on by a word
   * and sizes of its own; where a table has no sizes, only under the name of another floor.
   */
  private goesOn(rest: string[][], t: Table, heads: Head[], net: number | undefined, floor: boolean) {
    const sizes = heads.filter(isSize).map((h) => h.col);
    const words = t.heads.filter((h) => h.kind === "place" || h.kind === "label").map((h) => h.col);
    for (const r of rest) {
      if (this.isTotal(r, t)) continue;
      const word = words.map((c) => r[c]?.trim()).find(Boolean);
      if (!word) continue;
      if (MONEY.test(plain(word))) return false;
      const written = net === undefined ? null : figure(r[net]);
      const figures = heads.some((h) => !words.includes(h.col) && some(figure(r[h.col])));
      if (!figures && levelOf(word)) floor = true;
      else if (
        sizes.length ? sizes.some((c) => some(figure(r[c]))) && (net === undefined || some(written)) : floor && figures
      )
        return true;
    }
    return false;
  }

  /** What stands under the total before the money and before another table. */
  private leave(rest: string[][], t: Table, col: number | undefined) {
    const words = t.heads.filter((h) => h.kind === "place" || h.kind === "label").map((h) => h.col);
    for (const r of rest) {
      const word = tidy(words.map((c) => r[c]?.trim()).find(Boolean), 80);
      if ((word && MONEY.test(plain(word))) || isHeading(r.slice(t.from, t.to + 1))) return;
      const value = col === undefined ? null : figure(r[col]);
      if (word && some(value) && !this.isTotal(r, t)) this.left.push({ tab: this.name, what: word, file: text(value) });
    }
  }

  private read(t: Table) {
    for (const r of this.rows.slice(Math.max(0, t.row - 3), t.row)) {
      const words = (x: string[]) => x.filter((c) => c?.trim());
      // its own heading; two tables side by side have one each
      const [own, all] = [words(r.slice(Math.max(0, t.from - 1), t.to + 2)), words(r)];
      const heading = own.length === 1 ? own[0]! : all.length === 1 ? all[0]! : null;
      if (heading) this.level = levelOf(heading) ?? unitOf(heading) ?? this.level;
    }
    const title = titleOf(this.rows, t);
    if (NOT_MEASURED.test(plain(title))) return;
    if (t.types) return this.readTypes(t, t.types);
    if (at(t.heads, "deducted") !== undefined || at(t.heads, "ceiling") !== undefined) {
      const net = at(t.heads, "net");
      const cols = t.heads.filter(isSize).map((h) => h.col);
      const sized = this.rows.slice(t.body, t.end).filter((r) => cols.some((c) => some(figure(r[c]))));
      // a total on every row makes a plain list; walls have theirs under each room
      const own = sized.filter((r) => net !== undefined && figure(r[net]) !== null).length;
      if (sized.length && own * 2 < sized.length) return this.readWalls(t, title);
    }
    this.readList(t, title);
  }

  private readWalls(t: Table, title: string) {
    const { blocks, printed, rest } = blocksOf(this.rows, t, this.level);
    this.leave(rest, t, at(t.heads, "net"));
    const checks = printed.flatMap((x) => this.check(x.what, x.file, x.ours));
    const rooms = at(t.heads, "height") === undefined ? [] : blocks.flatMap((b) => roomOf(b) ?? []);
    if (rooms.length && rooms.length === blocks.length) {
      const key = (r: FileRoom) => plain(`${r.level ?? ""} ${r.nameAr}`);
      const before = (r: FileRoom) => this.known.find((x) => key(x) === key(r));
      const same = (r: FileRoom) => JSON.stringify(before(r)) === JSON.stringify(r);
      if (this.isCopy(t, title, JSON.stringify(rooms))) return;
      // the same rooms measured again for another trade are a sheet of their own, where the figures differ
      if (rooms.every((r) => !before(r) || same(r))) {
        this.checks.push(...checks);
        const fresh = rooms.filter((r) => !before(r));
        if (fresh.length < rooms.length) this.repeated = true;
        this.rooms.push(...fresh);
        return;
      }
    }
    const names = this.base ? [] : [title];
    const ceilings = blocks.filter((b) => b.ceiling);
    const walls = blocks.flatMap((b) =>
      b.walls.map(({ value: _v, sizes: _s, ...w }) => ({ ...w, place: join(b.level, b.place) })),
    );
    const added = this.add(t, this.nameOf(...names, ...(ceilings.length ? ["حوائط"] : [])), "m2", walls);
    const flat = ceilings.map((b) => rowOf({ place: join(b.level, b.place), length: text(b.ceiling!) }));
    if (this.add(t, this.nameOf(...names, "أسقف"), "m2", flat) || added) this.checks.push(...checks);
  }

  private readTypes(t: Table, types: NonNullable<Table["types"]>) {
    const placeCol = at(t.heads, "place") ?? at(t.heads, "label")!;
    const body = this.rows.slice(t.body, t.end);
    for (const type of types) {
      const net = at(type.heads, "net");
      if (net === undefined) continue;
      const [sizes, countCol] = [type.heads.filter(isSize).map((h) => h.col), at(type.heads, "count")];
      let [level, place]: [string | null, string | null] = [this.level, null];
      const found: Kinds[] = [];
      const totals: { file: Decimal; since: number; upTo: number }[] = [];
      for (const [i, r] of body.entries()) {
        const said = tidy(r[placeCol], 80);
        const written = figure(r[net]);
        const own = sizes.map((c) => figure(r[c]));
        const count = countCol === undefined ? null : figure(r[countCol]);
        const since = totals.at(-1)?.upTo ?? 0;
        // a total without a word beside it: what stands above it, again
        const above = found.slice(since);
        const again =
          !said &&
          some(written) &&
          above.length > 1 &&
          !own.some(some) &&
          isSumOf(written, [sum(above.map((f) => f.written))], above.length);
        if (again || this.isTotal(r, t)) {
          if (some(written)) totals.push({ file: written, since, upTo: found.length });
          // the floors are asked of all the kinds together: this one may have nothing on the next
          const heads = types.flatMap((x) => x.heads);
          if (!this.goesOn(body.slice(i + 1), t, heads, undefined, !!this.floorOf(r, t))) {
            this.leave(body.slice(i + 1), t, net);
            break;
          }
          continue;
        }
        const floor = said && !written ? levelOf(said) : null;
        if (floor) [level, place] = [floor, null];
        else place = said ?? place;
        if (some(written)) found.push({ level, place, sizes: own, count, written });
      }
      // a length of 1 beside a number is a way to write the number
      const counted = sizes.length < 2 && found.every((f) => (f.sizes[0] ?? D("1")).eq(1) && f.count?.eq(f.written));
      const unitCode = counted ? "pcs" : sizes.length > 1 ? "m2" : "lm";
      const nameAr = this.nameOf(type.name);
      const over = overOf();
      const read = found.map((f) => {
        const m = measuredRow(f.sizes, f.count, f.written, unitCode);
        if (!m) return [];
        const where = f.place && arabicRoomName(f.place);
        over.see(where, m, f.written);
        return [rowOf({ place: join(f.level, where), ...m.row })];
      });
      // the total under the last floor is often of all of them, table after table
      const before = this.sheets.find((s) => plain(s.nameAr) === plain(nameAr) && s.unitCode === unitCode)?.rows ?? [];
      const checks = totals.flatMap((x) => {
        const [since, here] = [read.slice(x.since, x.upTo).flat(), read.slice(0, x.upTo).flat()];
        const sums = [since, here, [...before, ...here]].filter((rows) => rows.length);
        return sums.length ? this.check(nameAr, x.file, ...sums.map((rows) => totalOf(rows, unitCode))) : [];
      });
      if (this.add(t, nameAr, unitCode, read.flat(), true, over.found())) this.checks.push(...checks);
    }
  }

  private readList(t: Table, title: string) {
    const col = (k: Head["kind"]) => at(t.heads, k);
    const cell = (r: string[], c: number | undefined) => (c === undefined ? null : figure(r[c]));
    const price = col("price") ?? Infinity;
    const sizeCols = t.heads.filter(isSize).map((h) => h.col);
    const areas = t.heads.filter((h) => h.kind === "amount").map((h) => h.col);
    const quantities = t.heads.filter(isQuantity);
    // beside sizes, the area is what they come to; a total after a price is money
    const net = t.heads.find((h) => h.kind === "net" && (h.col < price || !Number.isFinite(price)))?.col;
    const written = net ?? (sizeCols.length ? areas.at(-1) : undefined);
    const amount = areas.find((c) => c !== written);
    const listed = quantities.length < 2 && (written !== undefined || sizeCols.length > 0 || amount !== undefined);
    const typeCol = col("type");
    // the only words beside the sizes say which kind it is: each kind is a quantity of its own
    const split =
      col("label") === undefined && typeCol !== undefined && typeCol < Math.min(price, ...sizeCols, ...areas);
    const unitCode = unitFor(
      t.heads.filter((h) => h.kind !== "net" || h.col < price),
      `${this.name} ${title}`,
    );
    const body = this.rows.slice(t.body, t.end);
    // a column of totals the file fills says itself which rows count
    const filled = written !== undefined && body.some((r) => cell(r, written)?.gt(0));
    const parts = unitCode === "lm" && amount !== undefined ? [amount] : sizeCols.length ? sizeCols : [amount];
    const several = (this.tables.length > 1 || !this.base) && title ? [title] : [];
    const deductHeads = t.heads.filter((h) => h.kind === "deducted").map((h) => h.col);
    const measured = t.heads.filter((h) => h.col < price && h.kind !== "no" && h.kind !== "type" && h.kind !== "unit");

    const sheets = new Map<string, FileRow[]>();
    const per = new Map<Quantity, FileRow[]>(quantities.map((q) => [q.kind, []]));
    let level = this.level;
    let place: string | null = null;
    let pending: string | null = null;
    // since the last total
    let from = 0;
    let rows: FileRow[] = [];
    let each = new Map<Quantity, FileRow[]>();
    let [added, printed] = [ZERO, ZERO];
    const checks: Check[] = [];
    const over = new Map<string, ReturnType<typeof overOf>>();
    // each row a door by its name: "باب حمام رئيسي"
    const doors: FileRow[] = [];
    const about = plain(`${this.name} ${title}`);
    let onlyDoors = /(^| )(ال)?(باب|ابواب)( |$)/.test(about) && !ON_DOORS.test(about);
    let ownDoor = false;
    // a running length has no width: beside one, the width is only how wide the piece is
    const sized = unitCode !== "lm" || amount !== undefined || at(t.heads, "length") !== undefined;
    for (const [i, r] of body.entries()) {
      const whole = cell(r, written);
      const value = whole ?? cell(r, amount);
      const [own, ownPlace] = [col("label"), col("place")].map((c) => (c === undefined ? null : tidy(r[c], 300)));
      const sizes = sizeCols.map((c) => cell(r, c));
      // a total without a word beside it: what stands above it, again
      const again =
        !own &&
        !ownPlace &&
        !sizes.some(some) &&
        some(value) &&
        rows.length > 0 &&
        isSumOf(value, [added, printed], rows.length);
      if (again || this.isTotal(r, t)) {
        const all = [...sheets.values()].flat();
        const what = this.floorOf(r, t) ?? (title || this.name);
        const file = all.length ? this.printed(r, t, [body.slice(from, i), body.slice(0, i)], written) : null;
        checks.push(...this.check(what, file, ...[rows, all].filter((x) => x.length).map((x) => totalOf(x, unitCode))));
        for (const q of quantities) {
          const { nameAr, unitCode: unit } = QUANTITIES[q.kind];
          const both = [each.get(q.kind) ?? [], per.get(q.kind)!].filter((x) => x.length);
          if (both.length) checks.push(...this.check(nameAr, cell(r, q.col), ...both.map((x) => totalOf(x, unit))));
        }
        const rest = body.slice(i + 1);
        if (!this.goesOn(rest, t, measured, filled ? written : undefined, !!this.floorOf(r, t))) {
          this.leave(rest, t, written ?? amount);
          break;
        }
        [from, rows, each, added, printed] = [i + 1, [], new Map(), ZERO, ZERO];
        continue;
      }
      if (ownPlace) place = arabicRoomName(ownPlace).slice(0, 80);
      if (![whole, cell(r, amount), ...sizes, ...quantities.map((q) => cell(r, q.col))].some(some)) {
        const text = own ?? ownPlace;
        if (text && levelOf(text)) [level, place] = [levelOf(text), null];
        else pending = own ?? pending;
        continue;
      }
      const label = own ? arabicRoomName(own) : pending;
      pending = null;
      const where = join(level, place);
      for (const q of quantities) {
        const x = cell(r, q.col);
        if (!x?.gt(0)) continue;
        const row = rowOf({ place: where ?? label, length: str(x) });
        per.get(q.kind)!.push(row);
        each.set(q.kind, [...(each.get(q.kind) ?? []), row]);
      }
      if (!listed || (filled && !some(whole))) continue;
      const less = whole?.gt(0) ? cell(r, deductHeads.at(-1)) : null;
      const gross = some(less) ? whole!.plus(less) : whole;
      const m = measuredRow(
        parts.map((c) => cell(r, c)),
        cell(r, col("count")),
        gross,
        unitCode,
      );
      if (!m) continue;
      // a row that says it is taken away is, whatever sign its figure has
      const deduct = m.row.deduct || TAKEN_AWAY.test(plain(own ?? ownPlace ?? ""));
      const key = split ? this.nameOf(tidy(r[typeCol!], 80) ?? "") : this.nameOf(...several);
      const here = split ? join(title, where) : where;
      const read = [rowOf({ place: here, label: split ? null : label, ...m.row, deduct })];
      if (some(less))
        read.push(rowOf({ place: here, label: tidy(r[deductHeads[0]!], 300), ...alone(less.neg(), unitCode) }));
      const named = plain(own ?? ownPlace ?? "");
      onlyDoors &&= /^(ال)?باب /.test(named);
      if (OWN_DOOR.test(named)) ownDoor = true;
      else {
        // beside its sizes a door is one, or as many as the column of numbers says
        const count = unitCode === "pcs" ? m.row.count : str(cell(r, col("count")));
        doors.push(rowOf({ place: where, label, count: count ?? "1" }));
      }
      sheets.set(key, [...(sheets.get(key) ?? []), ...read]);
      if (!over.has(key)) over.set(key, overOf());
      if (sized) over.get(key)!.see(label ?? where, m, gross);
      rows.push(...read);
      if (value) [added, printed] = [added.plus(deduct ? value.abs().neg() : value), printed.plus(value)];
    }

    const took = [
      ...[...sheets].map(([key, xs]) => this.add(t, key, unitCode, xs, split, over.get(key)?.found())),
      ...quantities.map((q) =>
        this.add(t, this.nameOf(QUANTITIES[q.kind].nameAr), QUANTITIES[q.kind].unitCode, per.get(q.kind)!),
      ),
    ];
    if (took.includes(true)) this.checks.push(...checks);
    if (onlyDoors && (ownDoor || unitCode !== "pcs") && took.includes(true))
      this.add(t, this.nameOf(...several, DOORS_LISTED), "pcs", doors);
  }

  /**
   * The total a list prints: in its own column, or anywhere before the prices but for the sum of one of its sizes
   * (`above`: over the rows of this total, and over all of them).
   */
  private printed(row: string[], t: Table, above: string[][][], written: number | undefined) {
    const own = written === undefined ? null : figure(row[written]);
    if (own) return own;
    const other = new Set(t.heads.filter((h) => h.kind === "price" || isQuantity(h)).map((h) => h.col));
    const last = Math.max(...t.heads.filter((h) => !other.has(h.col) && h.kind !== "net").map((h) => h.col));
    for (let c = t.from; c <= last; c++) {
      const value = other.has(c) ? null : figure(row[c]);
      const sums = above.map((rows) => sum(rows.map((r) => figure(r[c]) ?? ZERO)));
      if (some(value) && !sums.some((x) => near(value, x))) return value;
    }
    return null;
  }
}

export function parseTakeoff(tabs: SheetRows[]): TakeoffFile {
  const out: TakeoffFile = { rooms: [], sheets: [], checks: [], left: [], skipped: [], repeated: [] };
  const read: { unit: string | null; rooms: FileRoom[] }[] = [];
  for (const { name, rows, hidden } of tabs) {
    // the rooms of "فيلا 2" are not those of "فيلا 1" again, whatever their names and sizes
    const known = (unit: string | null) =>
      read.filter((x) => !unit || !x.unit || x.unit === unit).flatMap((x) => x.rooms);
    const tab = new Tab(name, hidden ? [] : rows, known);
    if (tab.repeated) out.repeated.push(tab.name);
    else if (!tab.rooms.length && !tab.sheets.length) out.skipped.push({ tab: tab.name, hidden: !!hidden });
    // two tabs may keep a sheet of one name
    for (const s of tab.sheets) {
      let [own, n] = [s.nameAr, 2];
      while (out.sheets.some((x) => x.nameAr === own)) own = `${s.nameAr} (${n++})`;
      out.sheets.push({ ...s, nameAr: own });
    }
    if (tab.rooms.length) read.push({ unit: tab.unit, rooms: tab.rooms });
    out.checks.push(...tab.checks);
    out.left.push(...tab.left);
  }
  const several = new Set(read.map((x) => x.unit).filter(Boolean)).size > 1;
  out.rooms = read.flatMap((x) => x.rooms.map((r) => (several && x.unit ? { ...r, level: join(x.unit, r.level) } : r)));
  return out;
}
