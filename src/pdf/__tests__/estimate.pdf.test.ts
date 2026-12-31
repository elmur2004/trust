import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { afterAll, describe, expect, it } from "vitest";
import type { EstimatePdfData } from "@/modules/estimates/pdf-data";
import { closeBrowser, htmlToPdf, htmlToPng, toHtml } from "../render";
import { EstimatePdf } from "../templates/estimate";

const base: EstimatePdfData = {
  variant: "client-detailed",
  draft: false,
  company: { name: "TRUST للمقاولات والتصميم الداخلي", address: "القاهرة الجديدة — مصر", phone: "01001234567" },
  estimate: {
    number: "EST-2026-0007",
    title: "تأسيس لأعمال السباكة والعزل شقة",
    versionNo: 2,
    date: "2026-11-29",
    validUntil: "2026-12-13",
    region: "الشروق",
    areaM2: "320",
    client: { name: "م. كريم السعدني", phone: "01000000000", address: "العبور" },
  },
  // the company's own "مقايسة تأسيس لأعمال السباكة والعزل" (their current PDF), plus filler sections for page breaks
  sections: [
    {
      titleAr: "أعمال العزل",
      subtotal: "64480.00",
      photos: [],
      lines: [
        {
          n: 1,
          description:
            "بالمتر المسطح - عزل مائي لزوم ارضيات المطبخ والحمامات والتراس وعمل رقبة زجاجة بدهان 2 وجه سيكا توب سيل 107 مع الأخذ في الاعتبار فترة الجفاف بين كل وجه ويجب تنظيف السطح جيدا وعمل طبقة لياسة اسمنتية لتهيئة السطح ناعما قبل الدهان والبند محمل عليه اكريل فليكس 200 وش واحد ويتم إجراء اختبار المياه للتأكد من فعالية العزل مع نهو وتشطيب الأعمال طبقا لأصول الصناعة وحسب المواصفات وتعليمات المهندس المشرف كاملاً من جميعه.",
          unit: "م²",
          qty: "130",
          unitPrice: "370.0000",
          lineTotal: "48100.00",
          note: "السعر يختلف بناءً على تعديل اختيار الخامات من قبل العميل أو المهندس المسئول",
          internal: {
            materialUnitCost: "250.0000",
            laborUnitCost: "120.0000",
            contractor: "أحمد عبد الحميد",
            overrideReason: null,
          },
        },
        {
          n: 2,
          description:
            "بالمقطوعية - عزل مائي لعمل رقبة زجاجة لزوم الريسبشن والغرف والطرقة بدهان 2 وجه سيكا توب سيل 107 مع الأخذ في الاعتبار فترة الجفاف بين كل وجه مع نهو وتشطيب الأعمال طبقا لأصول الصناعة وحسب المواصفات وتعليمات المهندس المشرف كاملاً من جميعه.",
          unit: "مقط",
          qty: "1",
          unitPrice: "16380.0000",
          lineTotal: "16380.00",
          note: null,
          internal: {
            materialUnitCost: "9000.0000",
            laborUnitCost: "7380.0000",
            contractor: "أحمد عبد الحميد",
            overrideReason: "سعر متفق عليه",
          },
        },
      ],
    },
    {
      titleAr: "أعمال تأسيس السباكة",
      subtotal: "155000.00",
      photos: [],
      lines: [
        {
          n: 1,
          description:
            "بالمقطوعية - توريد وتركيب مواسير تغذية 3/4 بوصة من النوع البولي بروبلين وقطع التوصيل والمشتملات من إنتاج شركة أكواثيرم مع اختبار التركيب بضغط لا يقل عن 15 بار لمدة نصف ساعة على الأقل والسعر يشمل الربط مع الخط العمومي للتغذية لزوم الحمامات والمطبخ.",
          unit: "مقط",
          qty: "1",
          unitPrice: "73000.0000",
          lineTotal: "73000.00",
          note: "السعر يختلف بناءً على تعديل اختيار الخامات من قبل العميل أو المهندس المسئول",
          internal: {
            materialUnitCost: "50000.0000",
            laborUnitCost: "23000.0000",
            contractor: null,
            overrideReason: null,
          },
        },
        {
          n: 2,
          description:
            "بالمقطوعية - توريد وتركيب مدادات الصرف الداخلي بقطر 2 بوصة بولي بروبلين لزوم الشاورات والأحواض والمطبخ ومواسير صرف التكييفات من إنتاج شركة كيسل أو ما يماثلها والربط على المداد الخارجي بقطر 3 بوصة والسعر يشمل الاختبار بالمياه.",
          unit: "مقط",
          qty: "1",
          unitPrice: "80000.0000",
          lineTotal: "80000.00",
          note: "السعر يختلف بناءً على تعديل اختيار الخامات من قبل العميل أو المهندس المسئول",
          internal: {
            materialUnitCost: "55000.0000",
            laborUnitCost: "25000.0000",
            contractor: null,
            overrideReason: null,
          },
        },
        {
          n: 3,
          description:
            "بالمقطوعية - أعمال النظافة بعد انتهاء التأسيس وتعبئة المخلفات وناتج التكسير في شكائر وتنزيلهم ونقلهم إلى المقالب العمومية.",
          unit: "مقط",
          qty: "1",
          unitPrice: "2000.0000",
          lineTotal: "2000.00",
          note: null,
          internal: { materialUnitCost: "0.0000", laborUnitCost: "2000.0000", contractor: null, overrideReason: null },
        },
      ],
    },
    ...Array.from({ length: 3 }, (_, s) => ({
      titleAr: ["أعمال البياض ( المحارة )", "أعمال الكهرباء", "أعمال الدهانات"][s]!,
      subtotal: "125430.50",
      photos: [],
      lines: Array.from({ length: 6 }, (_, i) => ({
        n: i + 1,
        description: `بالمتر المسطح – توريد وعمل بند رقم ${i + 1} مع نهو وتشطيب الأعمال طبقاً لأصول الصناعة وتعليمات المهندس المشرف كاملاً من جميعه.`,
        unit: "م²",
        qty: "120.5",
        unitPrice: "372.88",
        lineTotal: "44932.04",
        note: i % 2 ? null : "السعر يختلف بناءً على تعديل اختيار الخامات من قبل العميل أو المهندس المسئول",
        internal: {
          materialUnitCost: "287.88",
          laborUnitCost: "85.00",
          contractor: "أحمد عبد الحميد",
          overrideReason: null,
        },
      })),
    })),
  ],
  totals: {
    directCost: "752583.00",
    supervisionPct: "15",
    supervisionAmount: "112887.45",
    discount: "2000.00",
    discountReason: "عميل قديم",
    taxAmount: "0.00",
    grandTotal: "863470.45",
    clientMaterials: { total: "195000.00", finishingCost: "1058470.45", supervised: false },
    internal: {
      subtotalMaterials: "580000.00",
      subtotalLabor: "172583.00",
      cost: "752583.00",
      margin: "110887.45",
      marginPct: "12.84",
    },
  },
  plan: [],
  cover: null,
  paymentTerms: [
    { label: "دفعة مقدمة عند التعاقد", percent: "30", amount: "259041.14" },
    { label: "بعد أعمال التأسيس", percent: "30", amount: "259041.14" },
    { label: "بعد أعمال التشطيب", percent: "30", amount: "259041.14" },
    { label: "عند التسليم", percent: "10", amount: "86347.03" },
  ],
  footerNote: "شركة TRUST For Construction & Decoration هي صاحبة الحق في تمديد صلاحية العرض أو تعديل الأسعار",
  termsText:
    "جميع الأسعار بالجنيه المصري.\nالأسعار غير شاملة ضريبة القيمة المضافة.\nالأسعار المذكورة في عرض السعر سارية لمدة 3 شهور من تاريخ تحرير المقايسة ما لم يحدث تغيير في الأسعار.",
  notes: null,
  materials: [
    { name: "طوب أحمر", unit: "عدد", qty: "6930" },
    { name: "أسمنت بورتلاندي", unit: "طن", qty: "3.6" },
  ],
};

const out = path.join(process.cwd(), "test-results", "pdf");

/** Client copies must never carry internal numbers (DTO whitelist + template). */
const withoutInternals = (d: EstimatePdfData): EstimatePdfData => ({
  ...d,
  sections: d.sections.map((s) => ({ ...s, lines: s.lines.map(({ internal: _i, ...l }) => l) })),
  totals: { ...d.totals, internal: undefined },
});

describe("estimate PDFs (Chromium)", () => {
  afterAll(closeBrowser);

  it.each(["client-summary", "client-detailed"] as const)("%s carries the estimate number and version", (variant) => {
    const html = toHtml(createElement(EstimatePdf, { d: withoutInternals({ ...base, variant }) }));
    expect(html).toMatch(/رقم المقايسة :<\/dt><dd class="num">EST-2026-0007 · v2</);
  });

  it.each(["client-summary", "client-detailed", "internal-costing", "materials-list"] as const)(
    "%s renders an Arabic RTL A4 PDF",
    async (variant) => {
      const d = variant === "internal-costing" ? { ...base, variant } : withoutInternals({ ...base, variant });
      const html = toHtml(createElement(EstimatePdf, { d }));
      expect(html).toContain('dir="rtl"');
      expect(html).toContain("@font-face");
      expect(html).toContain("counter(page, arabic-indic)");
      if (variant !== "internal-costing") {
        for (const forbidden of ["أحمد عبد الحميد", "مصنعية/وحدة", "هامش المكتب", "التكلفة المحسوبة", "سعر معدّل"])
          expect(html).not.toContain(forbidden);
      } else {
        expect(html).toContain("ممنوع إرساله للعميل");
        expect(html).toContain("هامش المكتب");
      }
      const pdf = await htmlToPdf(html);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.length).toBeGreaterThan(20_000);
      // embedded font subsets
      expect(pdf.toString("latin1")).toMatch(/Alexandria|IBMPlexSansArabic/);
      // letters are letters: a font Chromium cannot embed comes out as Type 3, one drawing per letter
      expect(pdf.toString("latin1")).not.toContain("/Type3");
      mkdirSync(out, { recursive: true });
      writeFileSync(path.join(out, `${variant}.pdf`), pdf);
      writeFileSync(path.join(out, `${variant}.png`), await htmlToPng(html));
    },
  );

  it("draft PDFs carry the مسودة watermark", () => {
    const html = toHtml(createElement(EstimatePdf, { d: { ...withoutInternals(base), draft: true } }));
    expect(html).toContain("مسودة");
  });
});
