/** The office's long item texts, read in three parts for print. No word may go missing. */
import { describe, expect, it } from "vitest";
import { itemText } from "../lead";

const words = (s: string) =>
  s
    .replace(/[–—\-:]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

describe("itemText", () => {
  it("how it is counted, what it is, how it is made", () => {
    expect(
      itemText("بالمتر المسطح – توريد وعمل بياض تخشين للحوائط الداخلية مكونة من طبقة طرطشة ثم طبقة بياض بسمك 2 سم."),
    ).toEqual({
      basis: "بالمتر المسطح",
      lead: "توريد وعمل بياض تخشين للحوائط الداخلية",
      rest: "مكونة من طبقة طرطشة ثم طبقة بياض بسمك 2 سم.",
    });
  });
  it.each([
    ["بالمقطوعية - فك الشبابيك القديمة", "بالمقطوعية", "فك الشبابيك القديمة"],
    ["بالعدد: تركيب باب مصفح", "بالعدد", "تركيب باب مصفح"],
    ["بالمتر الطولي — وزر بورسلين", "بالمتر الطولي", "وزر بورسلين"],
    ["تركيب باركيه", "", "تركيب باركيه"],
    ["سباكة", "", "سباكة"],
    ["", "", ""],
  ])("%j", (text, basis, lead) => expect(itemText(text)).toMatchObject({ basis, lead, rest: "" }));

  it.each([
    "بالمتر المسطح - عزل مائي لزوم ارضيات المطبخ والحمامات والتراس وعمل رقبة زجاجة بدهان 2 وجه مع الأخذ في الاعتبار فترة الجفاف بين كل وجه",
    "بالعدد – توريد وتركيب باب داخلي (حشو كامل) بقشرة أرو طبيعي، شامل الحلق والبر والكالون",
    "أسمنت؛ رمل. وناتج تكسير : ونقل المخلفات للمقالب العمومية بعد انتهاء العمل كاملا وتسليم الموقع",
    "كلمة   بمسافات\\nوسطر تاني من غير أي وصف بعده لغاية ما الكلام يطول أوي أوي",
  ])("joined together it is the same text: %#", (text) => {
    const { basis, lead, rest } = itemText(text);
    expect(words([basis, lead, rest].join(" "))).toEqual(words(text));
    expect(lead.split(" ").length).toBeLessThanOrEqual(9);
  });
});
