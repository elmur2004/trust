/**
 * What a line says for an item. A name is short enough for lists; wording longer than that stands whole in the item's
 * description, which then begins with the name. `now` is the line's own text: priced again, a line keeps it while the
 * item is still called the same (two items of a file can share their first words and end differently).
 */
export function itemText(item: { nameAr: string; descriptionAr: string | null }, now?: string | null) {
  if (!item.descriptionAr?.startsWith(item.nameAr)) return item.nameAr;
  return now?.startsWith(item.nameAr) ? now : item.descriptionAr;
}
