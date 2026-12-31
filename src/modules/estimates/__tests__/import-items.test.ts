/** Which item of the catalog each line of a sheet is, where several works have the same words. */
import { describe, expect, it } from "vitest";
import { normalizeArabic } from "@/lib/arabic";
import { D } from "@/lib/money";
import { categoryNameOf, itemKey, itemsOfSheet, type Item } from "../import/items";
import type { ImportedLine } from "../import/parse";

const CLEANING = "نظافة ونقل ردش";
const line = (section: string, rate: string | null, description = CLEANING): ImportedLine => ({
  row: 1,
  section,
  description,
  unitText: "مقطوعية",
  unitCode: "lumpsum",
  qty: "1",
  rate,
  note: null,
  clientMaterials: null,
  sheetTotal: null,
});
const item = (id: string, section: string, price: string | null): Item => ({
  id,
  section: normalizeArabic(section),
  price: price ? D(price) : null,
});

/** A catalog that takes in what a sheet adds, the way the import writes it. */
const catalog = (...known: Item[]) => {
  const items = new Map<string, Item[]>(known.length ? [[itemKey(CLEANING, "lumpsum"), known]] : []);
  let made = 0;
  return {
    /** The items of a sheet's lines by their ids; `+` in front of one that is made for the line. */
    read(lines: ImportedLine[], mayAdd = true) {
      return itemsOfSheet(lines, items, mayAdd).map((x, i) => {
        if (!x) return null;
        if (x.id) return x.id;
        const l = lines[i]!;
        x.id = `${++made}`;
        const k = itemKey(l.description, l.unitCode!);
        items.set(k, [...(items.get(k) ?? []), { ...x, section: normalizeArabic(categoryNameOf(l)) }]);
        return `+${x.id}`;
      });
    },
  };
};
const [TILES, GYPSUM, WINDOWS] = ["سيراميك", "جبسون بورد", "ألوميتال"];

describe("the lines of a sheet and the items of the catalog", () => {
  it("the same words at two prices are two items, found again by their section and their price", () => {
    const c = catalog();
    const sheet = [line(TILES, "3000"), line(GYPSUM, "5000"), line(GYPSUM, "3000"), line(WINDOWS, "5000")];
    expect(c.read(sheet)).toEqual(["+1", "+2", "1", "2"]);
    expect(c.read(sheet)).toEqual(["1", "2", "1", "2"]);
  });
  it("a line at an item's own price is that item, whichever line comes first", () => {
    const c = catalog(item("known", TILES, "100"));
    const sheet = [line(TILES, "120"), line(TILES, "100")];
    expect(c.read(sheet)).toEqual(["+1", "known"]);
    expect(c.read(sheet)).toEqual(["1", "known"]);
    expect(c.read([...sheet].reverse())).toEqual(["known", "1"]);
  });
  it("another price in its own section is the same work with a new price", () => {
    const c = catalog(item("a", TILES, "3000"), item("b", GYPSUM, "5000"));
    expect(c.read([line(TILES, "5000"), line(GYPSUM, "5500")])).toEqual(["a", "b"]);
    expect(catalog(item("a", TILES, "3000")).read([line(WINDOWS, "4000")])).toEqual(["a"]);
    expect(catalog(item("a", TILES, null)).read([line(TILES, "4000")])).toEqual(["a"]); // priced by its materials
  });
  it("the sheet can't say which: neither, and no third one is made", () => {
    const c = catalog(item("a", TILES, "3000"), item("b", TILES, "5000"));
    expect(c.read([line(TILES, "4000"), line(TILES, null)])).toEqual([null, null]);
    expect(c.read([line(TILES, "5000")])).toEqual(["b"]);
  });
  it("nothing is added unasked, nor for a line without a price; one of an unknown unit is nobody's", () => {
    expect(catalog().read([line(TILES, "3000")], false)).toEqual([null]);
    expect(catalog(item("a", TILES, "100")).read([line(TILES, "120"), line(TILES, "100")], false)).toEqual([null, "a"]);
    expect(catalog().read([line(TILES, null)])).toEqual([null]);
    expect(catalog(item("a", TILES, "100")).read([line(TILES, null), { ...line(TILES, "1"), unitCode: null }])).toEqual(
      ["a", null],
    );
  });
});
