# Phase 3 demo — CRM + quotations (متابعة العملاء والكوتيشنز)

What you can see: the client pipeline (board + table) with automatic stage moves from real events, client profiles with a timeline, visits (free or paid), the services price list, quotations with an Arabic PDF, acceptance creating a draft invoice, and the accountant issuing it with a gapless number.

Setup: `pnpm db:seed` (adds 5 services, 7 clients across the stages, visits, quotations in each status, a draft and an issued invoice). Run the worker for PDFs.

## Script

1. `mahmoud` → **الإعدادات → أسعار الخدمات**: زيارة موقع 500، عمل مقايسة 1,500، استشارة 1,000، تصميم 2D 100/م²، 3D 250/م² (owner to confirm). Mark a service free → its price becomes 0.
2. **العملاء** → board by stage (عميل محتمل → زيارة → كوتيشن → مقايسة → تعاقد → تنفيذ → تسليم، خسرناه). **عميل جديد**: name + mobile is enough → code `CL-2026-000N`, card under "عميل محتمل". A phone already used warns but does not block.
3. Profile → **حدد زيارة** (paid, engineer شيماء) → the card moves to "زيارة" by itself and the engineer gets a notification. **اتعملت** with an outcome → **اعمل كوتيشن** → `QUO-2026-000N` opens with the visit line.
4. Add "عمل مقايسة تفصيلية", a discount with a reason → **ابعت للعميل** → the quotation freezes, the client moves to "كوتيشن", **ملف PDF** opens the Arabic quotation.
5. **سجّل رد العميل → وافق** → a draft invoice appears; as `ahmed.acc` open it → **إصدار الفاتورة** → `INV-2026-000N`, the quotation shows "اتعمله فاتورة", the invoice PDF opens.
6. Back as manager: **مقايسة جديدة** from the profile (client prefilled) → send it → the client moves to "مقايسة"; record acceptance → "تعاقد". Later visits never move the client back.
7. Board: drag a card or use **انقل إلى** → "خسرناه" asks for the reason. Events on a lost client are only logged in the timeline.
8. **الداشبورد**: approvals waiting, overdue follow-ups, clients per stage with this month's conversion.
9. A sent quotation → **نسخة جديدة** → sending the copy closes the old one as "اترفض — استُبدل بـ …".

Automated: `pnpm test` (stage rules), `pnpm test:int` (stage hooks from visits/quotations/estimates, LOST rules + stale drags, quotation freeze 423, accept → draft invoice → issue by accountant only, replacement, gapless numbers under parallel creates, expiry, pipeline stats, authz), `pnpm test:e2e e2e/crm.spec.ts`.
