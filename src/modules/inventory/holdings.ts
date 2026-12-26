import { normalizeArabic } from "@/lib/arabic";
import { D } from "@/lib/money";
import type { MaterialOption } from "./repo";

/** What can be moved out of a store: only what it holds, searched as people type Arabic. */
export function holdings(list: MaterialOption[], q: string): MaterialOption[] {
  const key = normalizeArabic(q);
  return list.filter((m) => D(m.onHand).gt(0) && normalizeArabic(m.name).includes(key));
}
