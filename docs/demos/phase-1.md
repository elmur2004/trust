# Phase 1 demo — Catalog (البنود والأسعار)

What you can see: the item library with computed unit costs per region, BOM (مكونات البند) with waste, labour rates per region with contractor overrides, material price history with bulk updates, the "missing price" filter, suppliers, contractors, categories, units, regions, and the Excel import with a dry run.

Setup and logins: as in `docs/demos/phase-0.md` (`pnpm db:migrate && pnpm db:seed`; password `Trust@2026`). The seed adds 40 materials (global + الشروق/الزقازيق prices), 31 items in 11 sections, 5 suppliers and 4 contractors.

## Script

1. Sign in as `mahmoud` (manager) → **البنود والأسعار** → **البنود** (`/catalog/items`). Search `طوب احمر ٢٥` (no hamza — Arabic spelling variants match). "مباني طوب أحمر ٢٥ سم" shows materials/unit 320.30, labour 85.00, unit cost **405.30 ج.م**.
2. Click it → drawer → **مكونات البند**: طوب 55 (default waste 5%), أسمنت 0.03 طن (waste 0), رمل 0.06 م³ (10%), مياه 0.02 م³.
3. **تفصيل التكلفة** → "معاينة في منطقة" = الشروق → 422.83 (regional brick/cement/sand prices and labour 95). Pick contractor أحمد عبد الحميد → labour 80 (his override wins).
4. Filter **ناقص سعر** → "تركيب كرانيش فوم" with a red "مفيش سعر مصنعية" chip. Open **المصنعيات**, add a global rate → it leaves the filter.
5. **الخامات** → أسمنت بورتلاندي shows global 4,500, الشروق 4,300, الزقازيق 4,100 and a rising sparkline (4,200 → 4,350 → 4,500). Open it → price history.
6. Tick 2–3 materials → **تعديل جماعي** → `7`, today → "اتضاف N سعر جديد"; the item costs using them go up on `/catalog/items`. History rows are never edited (a correction is a newer row).
7. "سعر جديد" on أسمنت with **السعر لكل = شيكارة** `230` → stored as 4,600 per طن (1 شيكارة = 0.05 طن).
8. **المصنعيات** → matrix item × region; click a cell to add a rate. **المقاولين** / **الموردين** / **الأقسام** / **الوحدات** / **المناطق**: add, edit, archive.
9. **استيراد إكسل** → kind "بنود ومصنعيات" → upload a sheet with headers `الكود، البند، القسم، الوحدة، المصنعية` → **معاينة** shows the mapping, row errors (unknown unit, bad number) and new categories → tick "استورد الصفوف السليمة بس" → **استيراد**. Re-importing the same file adds nothing.
10. Sign in as `ahmed.acc` (accountant): everything visible, no edit buttons, no import tab. As `shaimaa` (site engineer): `/catalog` is not reachable.
11. `/audit` shows every catalog change (bulk updates as one row).

Automated: `pnpm test` (calculator: `src/modules/catalog/__tests__/pricing.test.ts`, import parsing), `pnpm test:int` (catalog service + import incl. 500 items < 10 s and races), `pnpm test:e2e e2e/catalog.spec.ts`.
