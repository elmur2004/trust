# Phase 2 demo — Estimates + PDF (المقايسة)

What you can see: estimates built from the catalog with the keyboard, templates, bundles ("بند بياخد معاه"), price overrides with reasons, supervision % and discount, payment schedule, internal review in the approvals inbox, sending (the version freezes), the client decision, new versions with a "prices changed" banner, and four Arabic PDFs.

Setup: as in `docs/demos/phase-0.md`, then `pnpm db:seed` (adds the template "شقة ١٥٠ م² تشطيب كامل", an accepted villa estimate, a Zagazig estimate with v1 sent + v2 draft, and one estimate waiting for review). Run the worker for PDFs: `pnpm worker:dev` (or `pnpm worker:build && pnpm worker`).

## Script

1. Sign in as `mahmoud` → **المقايسات** → **مقايسة جديدة** → title, client كريم سامي, region الشروق, "قالب: شقة ١٥٠ م² تشطيب كامل" → **إنشاء المقايسة**. Eight sections with ~25 priced lines open; the totals panel shows the 15 % supervision and the gold grand-total card.
2. In **أرضيات**: click "+ ابحث عن بند وضيفه", type `سيراميك ارضيات` (no hamza needed), **Enter**, type `40`, **Enter** → the line is added and the cursor is back in the search for the next item. A chip "ضيف البنود المرتبطة" appears when a related item (وزرة سيراميك) is missing.
3. Edit quantities with the keyboard: type, **Enter** moves down, **↑/↓** move between rows. Copy a column of numbers from Excel and paste it into a quantity cell → all rows below are updated in one step. **Ctrl+D** duplicates a line.
4. Change a line's contractor (أحمد عبد الحميد) → labour/unit changes. Click a unit price → **عدّل السعر** with a reason → the line shows "معدّل".
5. Supervision `12`, discount `2000` with a reason, edit the payment schedule (must total 100 %). The internal panel shows cost and office margin.
6. **ابعت للمراجعة** → **الموافقات** shows the card → **موافقة** → back on the estimate → **إرسال للعميل** → confirm → status "اتبعتت للعميل", validity = today + 14, no more editing.
7. **ملف PDF** → ملخص للعميل / تفصيلي للعميل / تكلفة داخلية / كشف الخامات (the first click says "الملف بيتجهز…" while the worker renders).
8. In the catalog raise أسمنت → reopen the sent estimate: totals and PDF unchanged. **نسخة جديدة** → v2 shows "في N بند أسعاره اتغيرت…" → **حدّث الأسعار**.
9. On a sent version **سجّل رد العميل** → "العميل وافق" → "نسخة جديدة" disappears (changes after acceptance are change orders, phase 4).
10. Sign in as `ahmed.acc`: estimates are visible with prices and totals only — no cost split, contractors, margin or internal PDF.
11. **قوالب المقايسات**: save any estimate as a template and start a new one from it.

Automated: `pnpm test` (golden totals + fast-check properties, contentHash stability), `pnpm test:int` (lifecycle, freeze after price changes, raw SQL attacks → 423, drift + refresh, decisions, roll-up, concurrent send, expiry, accountant DTO), `pnpm test:pdf` (4 variants rendered with Chromium; PNG/PDF samples in `test-results/pdf/`), `pnpm test:e2e e2e/estimates.spec.ts`. Manual speed test: `docs/testing/estimate-speed.md`.
