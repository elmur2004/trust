# Phase 8 demo — payroll

Seeded data (`pnpm db:seed`, password `Trust@2026`):

- Policy v1 with the spec's defaults.
- Salaries for everyone but the owner: م. يوسف gets a raise on 16 October, أ. أحمد is paid by bank transfer, and "عم سيد" was hired on 15 October without a system account.
- October evidence for م. شيماء: a 40-minute late, an absence, a missed location check, a missing daily report, and 120 minutes of approved overtime. م. يوسف has a 70-minute late.
- The October run is computed, with a 500 bonus for يوسف and a 500 custody deduction for شيماء.

1. **Owner (amr)** → المرتبات → اللائحة:
   - The rules on one form: late and early-leave tiers with the grace, absence, the daily report, the missed check, overtime, incentives.
   - "احفظ نسخة جديدة" creates version 2; the history lists the versions.
2. **Accountant (ahmed.acc)** → المرتبات → "مرتبات 10/2026":
   - The steps bar and the totals.
   - "محتاجين نظرة (3)": شيماء, يوسف, عم سيد ("مفيش حضور متسجل"). "الباقي سليم (4)" is folded.
   - Open شيماء: each line with its basis and evidence (تأخير 40 دقيقة — 05/10 → ½ يوم; غياب — 12/10; ما أكدش مكانه; ديلي ريبورت مش متسلم; أوفر تايم 120 دقيقة; خصم من رصيد العهدة).
   - "سطر يدوي" (needs a reason) and "خصم من العهدة" (up to the balance) are available while the run is computed.
3. Accountant → "خلصت مراجعتي".
   - Open attendance exceptions or a negative net block this step. Data that changed since the compute asks for "احسب تاني".
4. **Manager (mahmoud)** → the run → "رجّعه للمحاسب" with a comment.
   - The accountant sees the comment, marks it "اتحل" and reviews again.
   - The manager → "المراجعة تمام".
5. **Owner** → "اعتماد المرتبات":
   - The run moves to "فترة الاعتراض" for 48 hours.
   - October's attendance, reports, leave, overtime and salaries can no longer change.
   - The exports (bank, cash with signatures, accounting summary) appear.
6. **Site engineer (shaimaa) at 390 px** → المزيد → قسيمة المرتب → "مرتب 10/2026":
   - The net and every line.
   - "اعتراض" on a line, with a reason; it works offline through the outbox.
   - The accountant answers from the run page: "تعديل السطر" (only during the window), "ترحيل الفرق للشهر الجاي", or "رفض". The engineer sees "رد المحاسب".
7. After 48 hours the worker locks the run: شيماء's custody deduction becomes a custody return, once. Nothing in the run can change after that. The accountant marks it "اتصرف" with the payout date.
8. الموظفين: the list with the current salary, and a profile with schedule, payment method, bank details and salary history ("مرتب جديد" from a date; never inside an approved month).
   - المرتبات → الأوفر تايم: record overtime for an employee and day; someone else approves it.

Acceptance covered by tests:

- **Compute fixtures:**
  - every rule kind, with the boundaries 15/16/30/31/60/61;
  - free lates;
  - absence vs unpaid leave, paid leave;
  - one report deduction per day, confirmed pings only;
  - approved vs measured overtime;
  - incentives only for a whole month;
  - a hire on the 15th, a raise mid-month with the day rate of the evidence day;
  - DST months;
  - manual lines, adjustments, negative net, the over-5-days flag;
  - policy validation.
- **Determinism:** the hash is the same in any order, and identical inputs give identical lines.
- **Service:**
  - recompute keeps the same hash and lines;
  - open exceptions block the review; a decided exception makes the run stale;
  - roles at every step; send back with comments;
  - the 48 h window, and frozen data from approval (attendance, salary, recompute, manual lines → refused);
  - disputes (own only, one open per line, adjust in the window, carry after the lock);
  - the lock job at the window's end, idempotent, with custody posted once;
  - locked rows refused even by direct SQL;
  - the carried difference paid next month;
  - overtime with four eyes.
- **e2e:** the review chain with send back, evidence and exports after approval, a dispute at 390 px answered by the accountant.
