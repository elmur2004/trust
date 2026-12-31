/**
 * The company's item texts are long specifications that open with how the item is counted and what it is
 * ("بالمتر المسطح – توريد وعمل بياض تخشين للحوائط مكونة من …"). For print they are read in three parts, so the eye finds
 * the item first. Nothing is added, dropped or reordered: the parts joined together are the text.
 */
export interface ItemText {
  /** "بالمتر المسطح", without its dash. */
  basis: string;
  lead: string;
  rest: string;
}

const BASIS =
  /^(ب?ال?متر\s+(?:ال)?(?:مسطح|طولي|الطولي|مكعب)|ب?ال?مقطوعي[ةه](?:\s+(?:ال)?مسطح)?|بالعدد|عدد|بالوحدة|بالقطعة|بالنقطة)(\s*[–—\-:.]+\s*)/;
/** Where the name of the item ends and its specification starts. */
const SPEC =
  /^(و?(مكون|مكونه|مكونة|يشمل|تشمل|شامل|شاملة|شامله|يتم|يجب|طبقا|طبقاً|وفقا|وفقاً|حسب)|من|مع|نوع|انتاج|إنتاج|بدهان|بمون|بمونة|بمونه|بسمك|سمك|بمقاس|مقاس|بقطر|قطر|بارتفاع|بعرض|والفئة|والفئه|والسعر|والبند|وذلك|وعمل|ثم|حتى|حتي|لحين|علي|على|عبارة|عبارة عن|والتي|مزود|مزودة|شاملا|شاملاً|تنفيذ|بنظام|بنفس|بمادة|باستخدام|بواسطة)$/;
const MAX_WORDS = 9;
const MIN_WORDS = 3;

export function itemText(description: string): ItemText {
  const m = BASIS.exec(description);
  const basis = m ? m[1]! : "";
  const text = (m ? description.slice(m[0].length) : description).trim();
  const words = text.split(/\s+/);
  let n = 0;
  while (n < words.length && n < MAX_WORDS) {
    const w = words[n]!;
    if (n >= MIN_WORDS && (SPEC.test(w.replace(/[،,.:()]/g, "")) || w.startsWith("("))) break;
    n++;
    if (n >= MIN_WORDS && /[،,.:؛]$/.test(w)) break;
  }
  return { basis, lead: words.slice(0, n).join(" "), rest: words.slice(n).join(" ") };
}
