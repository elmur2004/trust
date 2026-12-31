/**
 * Which item of the catalog each line of a sheet is, by its words and its unit (pure). Two works can have the same
 * words, each at a price of its own ("cleaning", a lump sum at the end of every section): each of them is an item, told
 * apart by its section and its price.
 */
import { normalizeArabic } from "@/lib/arabic";
import { round4, type Decimal } from "@/lib/money";
import type { ImportedLine } from "./parse";

export const NAME_MAX = 200; // CatalogItem.nameAr; a longer text goes whole into its description
export const itemKey = (name: string, unitCode: string) => `${normalizeArabic(name.slice(0, NAME_MAX))}|${unitCode}`;
/** The category an item made of this line goes in. */
export const categoryNameOf = (l: Pick<ImportedLine, "section" | "description">) =>
  l.section || l.description.slice(0, 120);

export interface Item {
  /** Null: not in the catalog yet. */
  id: string | null;
  /** The name of its category, normalized. */
  section: string;
  /** Of an item that has one price of its own. */
  price: Decimal | null;
}

/**
 * For each line its item, one without an id where a new one is to be made of it (`mayAdd`), or null: a line on its own.
 * Lines that share an item get the same object. An item of the catalog goes first to the line that has its price; a
 * line at another price is that work with a new price, unless the sheet has the item at its own price as well.
 */
export function itemsOfSheet(lines: ImportedLine[], catalog: Map<string, Item[]>, mayAdd: boolean): (Item | null)[] {
  const found: (Item | null)[] = lines.map(() => null);
  const rates = lines.map((l) => (l.rate ? round4(l.rate) : null));
  const rows = new Map<string, number[]>();
  for (const [i, l] of lines.entries()) {
    if (!l.unitCode) continue;
    const k = itemKey(l.description, l.unitCode);
    rows.set(k, [...(rows.get(k) ?? []), i]);
  }
  for (const [k, same] of rows) {
    const items = [...(catalog.get(k) ?? [])];
    const prices = new Map<Item, Decimal>(); // each of them has in this sheet
    const give = (i: number, item: Item) => {
      found[i] = item;
      if (rates[i] && !prices.has(item)) prices.set(item, rates[i]);
    };
    /** Of the items in the line's own section, or else of all: the one at its price, or the only one. */
    const pick = (i: number, of: Item[], byPrice: boolean) => {
      const here = of.filter((x) => x.section === normalizeArabic(lines[i]!.section));
      const among = here.length ? here : of;
      const priced = among.filter((x) => rates[i] && x.price?.eq(rates[i]));
      return priced.length === 1 ? priced[0] : !byPrice && among.length === 1 ? among[0] : undefined;
    };
    for (const i of same) {
      const item = pick(i, items, true);
      if (item) give(i, item);
    }
    for (const i of same.filter((i) => !found[i])) {
      const rate = rates[i];
      const free = items.filter((x) => !rate || !prices.has(x) || prices.get(x)!.eq(rate));
      const item = pick(i, free, false);
      if (item) give(i, item);
      else if (mayAdd && rate && (!items.length || free.length < items.length)) {
        const made: Item = { id: null, section: normalizeArabic(categoryNameOf(lines[i]!)), price: rate };
        items.push(made);
        give(i, made);
      }
    }
  }
  return found;
}
