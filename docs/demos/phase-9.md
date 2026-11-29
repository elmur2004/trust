# Phase 9 demo: dashboards, notifications, settings and operations

Seeded data: `pnpm db:seed`, password `Trust@2026`.

1. **Owner (amr) → الرئيسية**:
   - The KPI strip: active projects, collected and spent this month, receivables, the pipeline (sent estimates),
     today's open attendance exceptions.
   - The hero card shows the cash position (collected − spent), plus this month's and last month's delta.
   - "مشاريع محتاجة نظرة": each project with its reason chips (position negative, an overdue invoice, a pending
     variance, no morning status today, behind schedule, portal locked).
   - The chart shows 12 months of collected vs spent, with "التفاصيل" opening the same numbers as a table.
   - "مستني قرارك": payroll waiting for the owner's approval, approvals by type, the 5 largest stock variances.
2. **Manager (mahmoud) → الرئيسية**:
   - The inbox tiles: approvals, reports to review, attendance exceptions, custody spends, overtime.
   - "المواقع النهارده": checked in, on site, missed location checks, and each active site with its morning status
     (or "مفيش حالة صباحية").
3. **Accountant (ahmed.acc) → الرئيسية**:
   - Invoices due this week, the overdue total, lock suggestions, custody spends waiting, contractor payments this
     month.
   - The latest payroll run with its status and payout date.
4. **The bell** (any staff user, top bar):
   - The unread count, and a drawer with the latest notifications. Opening one marks it read; "علّم الكل مقروء" marks
     them all.
   - "إعدادات الإشعارات" opens the preferences. Approvals and attendance are marked "إجباري" and can't be switched
     off. Muting "الشات" hides chat rows from the bell.
5. **Engineer (shaimaa) on the phone → اليوم**:
   - The custody balance card.
   - While the payroll dispute window is open, the payslip card links to "قسيمة المرتب".
   - المزيد → الإشعارات holds the same preferences.
6. **Ctrl+K** (staff): type "فيلا" or "اسامه".
   - Projects, clients, estimates and catalog items appear; Arabic spellings match each other.
   - The engineer sees only their own sites, and no clients or prices.
7. **الإعدادات → بيانات الشركة / المقايسات والكوتيشن / الحضور والتقارير والعهدة / الفواتير وقفل البوابة والمرتبات**:
   - Each field has bounds; values out of range are refused with the reason.
   - The manager can change attendance and company fields. The supervision %, finance and payroll fields are
     read-only (disabled) for the manager; the accountant edits them.
8. **الإعدادات → الإجازات والدوامات**:
   - Add a holiday.
   - A date inside October 2026, once the owner approved October's payroll, is refused: "الشهر ده اتعتمد في
     المرتبات".
   - Edit a schedule's hours, grace and weekend days.
9. **Owner → سجل العمليات**:
   - Filter by group (e.g. المرتبات), by person and by date.
   - "التفاصيل" shows before/after (the owner only). The manager sees the same rows without the details.
10. **Operations** (engineer-facing, `docs/runbook.md`):
    - `bash scripts/backup/restore-drill.sh trust` prints "restore drill passed".
    - `scripts/perf/dashboard-queries.ts` on the 30-project seed prints every p95 under 300 ms.
    - `scripts/perf/load.mjs` prints the per-route latencies and 0 errors.
