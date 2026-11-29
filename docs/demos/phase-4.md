# Phase 4 demo — projects, site stores and change orders

Seeded data: `pnpm db:seed` (password `Trust@2026`). The villa PRJ-2026-0001 has its accepted estimate linked (stock plan + milestones), receipts, an issue and a worker return, one over-plan receipt waiting for approval, an approved change order (CO-01), a draft (CO-02), a contractor with a payment, and a transfer to the Zagazig flat waiting for confirmation.

1. **Manager (mahmoud)** → المشاريع → PRJ-2026-0001. Overview: milestones (Σ = contract value), site map with the radius, costs by source.
2. المخزن tab: opens on "محتاج متابعة" when something is over plan or low; each row shows plan · received · issued · returned · on-hand with the striped plan bar ("فاضل 40" / "زيادة 2"). Movement history with reverse (manager only).
3. Record a receipt over the plan from "تسجيل حركة": the form says "الكمية دي هتزيد عن المقايسة بـ … — محتاج موافقة" and asks for the reason. الموافقات → approve → the movement posts and the plan rises ("زيادة عن المقايسة").
4. المقايسة والتعديلات: open CO-02 → add a line → ابعت للعميل → سجّل رد العميل → approved: the plan rows change immediately.
5. New manual project: مشروع جديد → مشروع يدوي → set the location (map pin or coordinates, or "استخدم مكاني الحالي") → الفريق: add a site engineer → تشغيل المشروع (client moves to "تنفيذ").
6. **Site engineer (shaimaa, phone 01012345678) on a phone** → المخزن: big buttons استلام · صرف · مرتجع صنايعي · تالف / فاقد; pick a material from the site's list; over-plan asks for a reason. Transfers coming in show "تأكيد الاستلام" / "رفض الاستلام".
7. **Engineer of the Zagazig flat (youssef)** → المخزن → confirm the transfer from the villa (not in that flat's plan → asks for a reason → waits for the manager).
8. Contractors tab (accountant ahmed.acc): record a payment → labour cost; void it with a reason → the cost entry is cancelled, nothing deleted.

Acceptance covered by tests: ledger property test (unit + DB), concurrent receipts over plan (exactly one posts), transfer pair (destination changes only on confirm; refusal reverses the OUT), change order updates the plan, idempotent `clientMutationId` (also under a race), moving-average transfer cost, authz (scoped engineers, destination-only confirm, no costs for field roles). e2e: `e2e/projects.spec.ts`, `e2e/field.mobile.spec.ts`.
