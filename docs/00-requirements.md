# 00 — Requirements (source of truth)

> Client: **TRUST — for Construction and Interior Design** (مكتب تصميم وتنفيذ تشطيبات، مصر).
> Source: the kickoff meeting transcript (`docs/research/meeting-transcript-ar.txt`), the owner's brief, and 9 rounds of decisions (recorded below).
> Language rule: code and docs are in English. The UI is Arabic-first RTL with an English toggle. Arabic domain words appear in this glossary and stay consistent everywhere.

## 1. Why this system exists

The office runs on WhatsApp, Excel and phone calls. The owner (م. عمرو) and the manager (م. محمود) spend their days chasing people, and the accountant loses one or two full days every month building payroll in Excel. Goods disappear from sites. Engineers fake their WhatsApp live location.

Guiding principles (stated in the meeting, they are product requirements):

1. **Anything repetitive must never be done twice.** BOQ items, bundles, prices and rules are entered once and reused.
2. **Show exceptions, not the normal.** A good system shows what went wrong. If 29 of 30 attendance punches are fine, the screen shows the one that is not. Dashboards and review screens are exception-first.
3. **The system is the bad cop.** Payment locks, deductions and over-BOQ warnings come from "the system", not from a person, so nobody has to argue face to face.
4. **Assume the worst user.** Design every check-in, photo and report flow assuming the engineer is trying to cheat.
5. **Fewer calls.** The furthest anyone should go is "check the system, I'm waiting for your approval".

## 2. Glossary

| Arabic             | English (code)                       | Meaning                                                                       |
| ------------------ | ------------------------------------ | ----------------------------------------------------------------------------- |
| مقايسة             | `Estimate` (BOQ)                     | Priced bill of quantities sent to the client                                  |
| بند                | `CatalogItem` / `EstimateLine`       | A standard work item, e.g. "مباني طوب أحمر م²"                                |
| مكونات البند / BOM | `ItemComponent`                      | Materials consumed per unit of an item (brick + cement + sand + water)        |
| خامة               | `Material`                           | A purchasable material with a unit and price history                          |
| مصنعية             | `LaborRate`                          | Labour cost per unit of an item, per region, optionally per contractor        |
| صنايعي / مقاول     | `Contractor`                         | A tradesperson or subcontractor (treated like a priced resource)              |
| منطقة              | `Region`                             | Pricing region: الشروق، الزقازيق، القاهرة…                                    |
| شركة / مورد        | `Supplier`                           | A company whose products are used (wallpaper, glass, شيش…)                    |
| نسبة الإشراف       | `supervisionPct`                     | Office margin applied on the estimate total                                   |
| كوتيشن             | `Quotation`                          | Price offer for a fixed-price service (visit, estimate, consultation, design) |
| الموقع             | `Project` / `Site`                   | The client's apartment or villa where work happens                            |
| مخزن الموقع        | `SiteStore`                          | Per-site stock, tied to the estimate quantities                               |
| استلام / تسليم     | `GoodsReceipt` / `Issue`             | Receiving goods on site / handing them out                                    |
| مرتجع              | `Return`                             | Goods returned (from a tradesperson at end of day, or to the supplier)        |
| تالف / فاقد        | `WriteOff`                           | Damaged or lost stock                                                         |
| تحويل              | `Transfer`                           | Stock moved between sites                                                     |
| تشيك إن / تشيك أوت | `CheckIn` / `CheckOut`               | GPS-fenced attendance at a site                                               |
| بينج               | `LocationPing`                       | Random in-day location verification                                           |
| تاسكات             | `Task`                               | Daily to-dos the manager assigns to a site engineer                           |
| ديلي ريبورت        | `DailyReport`                        | End-of-day report, submitted at check-out                                     |
| عهدة               | `Custody`                            | Petty cash given to an engineer; spends are recorded with invoices            |
| لائحة              | `PolicyRule`                         | Configurable payroll rules (deductions, incentives)                           |
| دفعة               | `ClientPayment` / `PaymentMilestone` | Client payment                                                                |
| قفل البوابة        | `PortalLock`                         | Client portal blocked until an invoice is paid                                |
| جاليري             | `Gallery`                            | Dated site photos, manager-approved before the client sees them               |

## 3. Users and roles

| Role            | Arabic         | Main job in the system                                                                         |
| --------------- | -------------- | ---------------------------------------------------------------------------------------------- |
| `OWNER`         | الأونر         | Sees everything. Lives in dashboards. Final payroll approval.                                  |
| `MANAGER`       | المانجر        | Approves almost everything: estimates, over-BOQ, photos for the client, tasks, payroll review. |
| `ACCOUNTANT`    | المحاسب        | Payments, invoices, custody (العهد) closing, payroll preparation, portal lock.                 |
| `SITE_ENGINEER` | المهندس المنفذ | Mobile PWA: check-in/out, tasks, daily report, photos, receive/issue goods, custody spends.    |
| `STOREKEEPER`   | أمين المخزن    | Optional. Oversees receipts, issues and transfers across sites.                                |
| `CLIENT`        | العميل         | Portal: gallery, progress, client chat, invoices. Username and password created by the office. |
| `DESIGNER`      | ديزاينر        | Optional, phase 2. Office staff with attendance only, plus design quotations.                  |

Permissions are role-based plus project membership (an engineer sees only the projects they are assigned to). "Who sees what" is decided by the office.

## 4. Modules (all in scope; Claude Code builds all of them in phases)

### M1 — Catalog and pricing (البنود والأسعار)

- Standard item library: the office picks from it in seconds. Free-form item codes are optional; the requirement is that items exist and are searchable, not a strict coding scheme. Items have category, unit, description AR/EN, optional supplier.
- **BOM per item**: each item lists component materials with quantity per unit and waste %. Example: 1 m² of red-brick masonry = N bricks + X kg cement + Y m³ sand + water.
- **Materials** with unit and price history (effective dates).
- **Labour (مصنعية)**: a default rate per item per region, plus an optional contractor-specific rate per region. When a contractor is selected on a line, their rate wins.
- **Suppliers**: supplier items are normal items tagged with a supplier and filterable by supplier.
- Price changes never alter issued estimates. Every estimate line keeps a price snapshot. A "refresh to current prices" action exists on drafts.

### M2 — Estimates / BOQ (المقايسة) — the most important module for the owner

- Goal: an estimate that takes 10 days today should take 10 minutes.
- Build from the catalog by search plus quantities. Lines are grouped by section (e.g. كهرباء، سباكة، محارة، دهانات…).
- Line cost = materials (BOM × quantity × current material prices) + labour (region or contractor rate × quantity). Unit prices are editable per line (override with reason).
- Templates: save an estimate as a template (e.g. "شقة 150م² تشطيب كامل") and start new estimates from it.
- **Supervision %**: a default from settings, editable per estimate, applied to the estimate total.
- Versions: v1, v2… Each sent version is immutable. Statuses: draft → internal review → sent → accepted / rejected.
- PDF output with **multiple templates** (e.g. detailed internal, client summary, items-only). Branded with TRUST identity. Arabic RTL.
- The accepted estimate becomes the **budget and stock plan** of the project (drives M5).

### M3 — Quotations and services (الكوتيشنز)

- Fixed-price services: site visit (can be free), estimate preparation, consultation, design 2D/3D (per m² or per project).
- Flow: visit → (optional) estimate quotation → client pays → estimate is prepared.
- Quotation PDF, status tracking, conversion to invoice.

### M4 — Clients and sales pipeline (متابعة العملاء)

- Pipeline: Lead → Visit → Quotation → Estimate → Contract → Execution → Handover. A client can stop at any stage.
- Client profile: contacts, region, source, history of visits, quotations, estimates, projects, payments.
- Activity log and next action per client.

### M5 — Projects, site stores and inventory (الموقع والمخزن)

- A project = one site with a geofence (center + radius, default 100 m, editable; optional polygon later), an assigned site engineer, a manager, a client.
- **One store per site** (central warehouse is phase 2; the data model supports it now).
- Store "containers": each material's planned quantity comes from the accepted estimate (BOM roll-up). The system tracks received, issued, returned and remaining against plan. Example: plan 100, received 60 → remaining 40. Received 102 → over by 2.
- Movements: purchase receipt (quantity + photo of goods/invoice, by the site engineer), issue to a tradesperson, end-of-day return, return to supplier, transfer between sites, write-off with reason and photo.
- Over-plan rule: any request or receipt beyond the estimate quantity shows a warning, requires a reason, and needs manager approval. It is logged as a variance on the project.
- Every receipt and handover is signed in-app by the responsible person (site engineer).

### M6 — Attendance with GPS geofence (الحضور والانصراف)

- The site engineer **must** check in from inside the site geofence to start working; check-in is not optional because tasks unlock only after check-in.
- Check-in captures: GPS position + accuracy, a **live camera photo** (no gallery upload), server timestamp, device info.
- Rejected when: outside the radius, GPS accuracy worse than a threshold (default 100 m), or the photo is missing.
- **Random pings** during working hours: push notification asks the engineer to confirm location (+ optional photo) within N minutes.
- Check-out also requires being inside the geofence, and requires the daily report (or an "incomplete" reason).
- Multi-site days: check out of site A, check in to site B; travel time is tracked separately.
- Morning rule: between 7:00 and 7:30 the engineer posts site photos (or a status note such as "materials on the way") so management knows whether the site is running today.
- Office staff: import the fingerprint device Excel export; the system detects and shows only the problems (missing in/out, duplicates, out without in, late).
- Monthly attendance summary feeds payroll automatically.

### M7 — Tasks and daily reports (التاسكات والديلي ريبورت)

- The manager assigns daily tasks per site and engineer.
- The engineer completes tasks with photos. At check-out the daily report is generated from completed tasks plus notes plus photos.
- The engineer can close the day with an incomplete report plus a reason.
- The manager (or the area engineer) marks each daily report **accepted / rejected**, nightly, exception-first.
- The month report counts: reports submitted, accepted, rejected; days on time, late, absent.

### M8 — Payroll (المرتبات)

- Inputs: base salary per employee, attendance summary, daily-report summary, approved overtime, custody balances, incentives.
- **Configurable policy (لائحة)** with sensible defaults, e.g. a missing daily report = ¼ day deduction; lateness tiers; absence; overtime multiplier.
- Approval flow: system computes → accountant reviews → manager comments/approves → owner approves → locked. Screens show **exceptions only** (people with deductions, anomalies). Employees get a 48-hour window to dispute before lock.
- After lock nobody can edit; the payout date is fixed (e.g. the 2nd of the month).
- Output: payslips, export.

### M9 — Custody / petty cash (العهد)

- Each engineer can hold a custody balance. Spends are recorded with amount, category, project and an invoice photo.
- The accountant reviews, approves or rejects spends and settles (closes) the custody. Approved spends post as project costs.

### M10 — Client finance and portal lock (الفلوس وقفل البوابة)

- Payment milestones per project, client invoices, payments recorded manually (cash / transfer / InstaPay with receipt photo). Online payment (Paymob) is phase 2; keep an interface for it.
- Working-cash-flow watch: when project spend exceeds client payments, or an invoice is overdue, the system **suggests** a lock to the accountant; the accountant locks.
- When locked, the client portal shows only a polite full-screen invoice popup ("ادفع المستحق لتفعيل المتابعة"): no gallery, no progress, no chat. It unlocks automatically when the payment is recorded. The accountant has a hidden override.

### M11 — Client portal (بوابة العميل)

- Gallery by date and by item/section, only manager-approved photos (Facebook-admin style: see 50, publish 10).
- "What happened today": progress from completed tasks, shown in client-friendly wording.
- Client chat, invoices and payments.
- Mass download of approved photos.

### M12 — Project chats (الشات)

- Two chats per project: **client chat** (client + office) and **internal chat** (staff only).
- Accountant can request payments inside the client chat (posts an invoice card).

### M13 — Gallery and media

- Photos are stored on the same server (local disk volume), compressed and thumbnailed, EXIF time/location kept, a watermark with the TRUST logo and date on client-facing copies.
- Mass upload (engineer) and mass download (zip) for staff and clients.

### M14 — Dashboards and notifications

- Owner dashboard: active projects, money (collected, spent, outstanding, at-risk projects), estimate pipeline, attendance exceptions today, stock variances, top issues.
- Manager dashboard: approvals queue (estimates, over-BOQ, photos, reports, custody), sites not started today.
- Accountant dashboard: payments due, lock suggestions, custody to settle, payroll status.
- Engineer home (mobile): check-in button, today's tasks, store, report.
- Notifications: PWA web push plus an in-app bell. WhatsApp is phase 2. Note: iOS web push works only after the user adds the PWA to the Home Screen from Safari; onboarding must walk engineers through that.

## 5. Decisions log (from the 9 question rounds)

| Topic              | Decision                                                                          |
| ------------------ | --------------------------------------------------------------------------------- |
| Stack              | Next.js (App Router, TypeScript) full-stack + Prisma + PostgreSQL                 |
| Mobile             | PWA now (engineer app), native (Expo) later — keep the API clean for it           |
| UI language        | Arabic RTL primary + English toggle                                               |
| Tenancy            | Single office (TRUST) only                                                        |
| Phasing            | Full plan for all modules; Claude Code builds all of them, phase by phase         |
| Hosting            | Contabo VPS, Docker Compose                                                       |
| Media storage      | Same server (local volume), behind a storage interface so S3/R2 can be swapped in |
| Scale              | 20–50 employees, 10–30 concurrent sites                                           |
| Item coding        | Items must exist and be selectable; codes optional                                |
| Item pricing       | Materials (BOM) + labour separately                                               |
| Labour             | Default per region + contractor override                                          |
| Supervision %      | Default on total, editable per estimate                                           |
| Old estimates      | Keep snapshot prices + price history; manual refresh on drafts                    |
| Supplier items     | Normal items, filterable by supplier                                              |
| Services           | Site visit, estimate, consultation, design 2D/3D                                  |
| PDF                | Multiple templates to choose from                                                 |
| Pipeline           | Lead → Visit → Quotation → Estimate → Contract → Execution → Handover             |
| Portal lock        | System suggests, accountant locks; auto-unlock on payment                         |
| Client payment     | Manual recording now, Paymob later                                                |
| Client login       | Username + password created by the office                                         |
| Stores             | One per site; central warehouse phase 2                                           |
| Over-plan          | Warning + mandatory reason + manager approval                                     |
| Receiving          | Quantity + photo of goods/invoice                                                 |
| Movements          | Issue + end-of-day return, return to supplier, transfer, write-off                |
| Geofence           | Per site, default 100 m                                                           |
| Anti-spoofing      | Live camera photo, reject poor accuracy, random pings                             |
| Multi-site         | Check-out A → check-in B                                                          |
| Office fingerprint | Import Excel, show problems only                                                  |
| Payroll policy     | Default editable policy                                                           |
| Payroll approval   | System → accountant → manager → owner → lock, 48 h dispute window                 |
| Custody            | Per engineer, spends with invoice, accountant settles                             |
| Notifications      | PWA push + in-app bell                                                            |
| Brand              | TRUST logo colours (black, gold, cream); light mode only                          |
| Delivery           | Plan + specs + `.claude` + initial scaffold, as a zip                             |

### Phase 0 decisions (2026-11-28) — proposed defaults, applied, **owner to confirm**

The owner said "continue" without answering the Phase 0 questions, so these defaults are built in. Changing one is a small, contained edit (file noted).

| Topic                       | Decision                                                                                                                                                                                                                                         | Where                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| STOREKEEPER scope           | Unscoped: oversees every site store (spec "SITE_ENGINEER and CLIENT see only their projects"; transcript "مسؤول عن المخزون بشكل كامل")                                                                                                           | `SCOPED_ROLES` in `src/lib/auth/permissions.ts` |
| STOREKEEPER shell           | Field app (`/field`: check-in, store) + staff `/inventory` only                                                                                                                                                                                  | `src/lib/auth/routing.ts`                       |
| DESIGNER                    | Can sign in; field app with "اليوم" and "المزيد" (payslip later). No other permissions until phase 2                                                                                                                                             | `homeFor`, `FIELD_NAV`                          |
| Login identifier            | Username **or** Egyptian mobile; a phone belongs to one account (unique); usernames are Latin lowercase `^[a-z][a-z0-9_.]{2,31}$`                                                                                                                | `phone-login-plugin.ts`, DB CHECKs              |
| Account management          | OWNER manages everyone; MANAGER manages SITE_ENGINEER/STOREKEEPER/DESIGNER/CLIENT; ACCOUNTANT manages CLIENT accounts; nobody changes their own account; the last active OWNER cannot be demoted or deactivated; client accounts keep their role | `canManageAccount`, `users/service.ts`          |
| Session length              | SITE_ENGINEER/STOREKEEPER/CLIENT 30-day sliding; OWNER/MANAGER/ACCOUNTANT/DESIGNER 12 h absolute from sign-in                                                                                                                                    | `session-policy.ts`                             |
| Locale toggle               | User menu (staff/portal), field "المزيد", login page; stored in a cookie and `User.locale`                                                                                                                                                       | `setLocaleAction`                               |
| Money settings              | Keys under `finance.*`, `payroll.*`, `services.*` and `estimate.defaultSupervisionPct` need `settings.money` (OWNER/ACCOUNTANT); the rest `settings.manage` (OWNER/MANAGER)                                                                      | `settingActionFor`                              |
| Passwords                   | Minimum 8 characters; office-issued one-time passwords (`xxxx-xxxx-xxxx`) are shown once and must be changed at first sign-in                                                                                                                    | `users/core.ts`                                 |
| Weekend / hours (seed only) | Friday weekend, site 08:00–16:00, office 09:00–17:00 until the owner answers                                                                                                                                                                     | `prisma/seed.ts`                                |

### Phase 1 decisions (2026-11-29) — catalog defaults, applied, **owner to confirm**

Details and rationale: `docs/plans/phase-1.md`.

| Topic                 | Decision                                                                                                                                                                                                                                                                                                                                            | Where                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Price resolution      | Region price beats global; inside a region tier the item's own supplier wins, then rows without a supplier, then any supplier; newest effective date wins                                                                                                                                                                                           | `catalog/pricing.ts`      |
| Labour resolution     | Contractor + region → contractor (any region) → region default → global default; no row = "no labour price" flag (a 0 rate is valid)                                                                                                                                                                                                                | `catalog/pricing.ts`      |
| Contractor regions    | A contractor lists the regions they serve; it only filters/sorts the picker, it never blocks a rate                                                                                                                                                                                                                                                 | `ContractorRegion`        |
| FIXED items           | One unit price counted as materials, labour 0, no BOM; "client supplies materials" not allowed on FIXED lines (phase 2)                                                                                                                                                                                                                             | `computeItemCost`         |
| Optional components   | Left out of the catalog cost and of the missing-price flag                                                                                                                                                                                                                                                                                          | `computeItemCost`         |
| Price history         | Insert-only (DB trigger); a correction is a newer row; bulk "+%" adds a new row per current (region, supplier) series, one audit row per batch, idempotent per submit                                                                                                                                                                               | `catalog/service.ts`      |
| Categories            | Two levels (section → subsection)                                                                                                                                                                                                                                                                                                                   | `saveCategory`            |
| Archive               | Items, materials, suppliers, contractors, units, regions, categories are archived, never deleted                                                                                                                                                                                                                                                    | `setActive`               |
| Excel import          | Three kinds (materials + prices, items + labour, BOM); match by code then Arabic name; unknown units/regions are errors, missing suppliers/categories are created; error rows block the commit unless "valid rows only"; a BOM item with an error row is skipped whole; empty cells never wipe existing data; re-importing adds no duplicate prices | `catalog/import/*`        |
| Accountant            | Sees catalog costs and labour (read-only), as in `catalog.view`                                                                                                                                                                                                                                                                                     | `permissions.ts`          |
| Units/regions screens | Under the catalog tabs for now (`/catalog/units`, `/catalog/regions`); the settings area (phase 9) links there                                                                                                                                                                                                                                      | `src/app/(staff)/catalog` |

### Phase 2 decisions (2026-11-29) — estimates defaults, applied, **owner to confirm**

Details: `docs/plans/phase-2.md` §Defaults (Q1–Q13). Summary: staff (owner/manager) record the client's decision with its channel and optional evidence (portal acceptance in phase 7); validity = send date + `estimate.validityDays` (14); templates are estimates of kind TEMPLATE; copies re-price live and drop overrides, a new version keeps snapshots and overrides; tax 0 and hidden; free-text lines allowed with a reason; payment terms optional but must total 100 %; numbers `EST-<year>-0001`; draft PDFs carry "مسودة"; the accountant gets client PDFs and the materials list, not internal costing.

Also applied in phase 2 (owner to confirm): a manager may approve an estimate they submitted (no four-eyes rule); accepting a version discards a newer draft version of the same estimate.

### Phase 3 decisions (2026-11-29) — CRM and quotations defaults, applied, **owner to confirm**

Details: `docs/plans/phase-3.md` §Defaults (Q1–Q13). Summary: invoices from accepted quotations start in phase 3 (draft on acceptance, issued by the accountant/owner with `INV-<year>-NNNN`; payments in phase 7); quotations `QUO-<year>-NNNN`, clients `CL-<year>-NNNN`; events move a client forward only and never out of LOST (visit scheduled → VISIT, quotation sent → QUOTATION, estimate sent → ESTIMATE, estimate accepted → CONTRACT, project started → EXECUTION, handover → HANDOVER); LOST needs a reason (price, no reply, competitor, postponed, other); manual moves allowed between LEAD and CONTRACT, project stages are automatic; free visits have no quotation, paid visits offer a prefilled quotation; revising a sent quotation = a new copy that replaces it when sent; quotation discount ≤ subtotal with a reason; default service prices visit 500, estimate preparation 1,500, consultation 1,000, 2D 100/m², 3D 250/m²; invoice due in 7 days; "start estimate" without a paid estimate-preparation quotation is a soft warning only (setting off).

### Phase 4 decisions (2026-11-29) — projects and inventory defaults, applied, **owner to confirm**

Details: `docs/plans/phase-4.md` §Defaults (Q1–Q12). Summary: projects `PRJ-<year>-NNNN`, change orders `<project>-CO-NN`; owner/manager create a project from an ACCEPTED estimate version (stock plan = the BOM roll-up in base units, payment milestones = the version's payment terms) or manually (an accepted version of the same client can be linked once later); the geofence is optional while PLANNED (radius 20–1000 m, default 100) and required to start; PLANNED → ACTIVE also needs a site engineer and moves the client to EXECUTION; ACTIVE ⇄ ON_HOLD; HANDED_OVER moves the client to HANDOVER and allows only returns to supplier, transfers out, write-offs, adjustments and reversals; CLOSED allows nothing and needs no pending movements or outgoing transfers waiting elsewhere. Stock: one material per movement; net received against the plan = receipts + transfers in − returns to supplier; a receipt (or a confirmed transfer in) over the remaining plan needs a reason and waits for the manager (the plan rises by the over quantity when approved; the request is refused if the excess grew meanwhile); materials not in the plan always need approval; client-supplied materials stay in the plan at cost 0; corrections are reversals (manager only; transfers in and reversals are not reversible — transfer the goods back); transfers are staff-only (owner, manager, storekeeper) and the receiving site confirms or refuses (refusal sends the goods back); field roles record receipts, issues, worker returns, returns to supplier and write-offs (online only in phase 4) and request materials (over-remaining lines need a reason; approval does not change the plan). Stock value is a moving average per store: transfers out, returns to supplier and issues take value × qty / on-hand; a receipt without a price is estimated from the plan's unit cost, else counted at 0. Project cost entries: receipts and transfers in add, returns to supplier and transfers out remove, reversals negate; contractor payments (accountant/owner) post labour cost and a void posts the cancelling entry. Change orders: manager drafts (catalog-priced lines, amended accepted-estimate lines, or free lines; supervision % from the accepted version), submits to the client, staff record the decision; approval applies the BOM deltas to the plan (never below zero). Supplier bills (phase 7), receipt photos and signatures (phase 6, setting `inventory.requireReceiptPhoto`), and the offline outbox (phase 5) come later.

### Phase 5 decisions (2026-11-29) — field PWA and attendance defaults, applied, **owner to confirm**

Details: `docs/plans/phase-5.md` §Defaults (Q1–Q17). Summary: inside the fence = distance ≤ radius + min(accuracy, 50 m); the rejection says how many metres beyond that edge (rounded up to 10 m); site coordinates never reach the phone (the server sorts sites "nearest first" and only says near / close / far). Check-in only on ACTIVE projects with a geofence: site engineers at their member projects, storekeepers at any active site; every field user needs an Employee record. Each attempt needs a one-time server nonce (default TTL 120 s, 10 per minute per user), a live selfie and a site photo (camera only, stamped with the nonce, time and project); check-out needs the site photo. Every attempt is logged with its evidence, including refusals (outside, poor accuracy, stale position, nonce reused/expired, already checked in/out, ping closed); one exception per user/day/kind after 3 refusals. First device auto-approved; a later device raises NEW_DEVICE (max 5 devices). Jitter/speed/duplicate-photo (perceptual hash, hamming ≤ 6 within 30 days) only flag, never block. Location pings ("أكد مكانك"): a random daily quota per user, spread over the open session; OK within 10 min, LATE within 30 min (exception, never a deduction), else MISSED (no attempt) or FAILED (attempts, none passed) after a 3-minute upload grace; no push subscription or no delivery → SKIPPED + PUSH_DISABLED; closing the session (check-out, manager close, auto-close) cancels unanswered pings. Auto-close at the day's close time (setting) with NO_CHECKOUT; the nightly run finalises the day that ended and the two before it (a missed night catches up); office days are finalised by each fingerprint import for every active fingerprint employee (also those absent all period); a forgotten session of an earlier day closes at that day's close time when the next check-in or check-out arrives; a manager close is clamped to the session's day. Travel = gap between two different sites on one day, capped at 120 min, counted as work. Without a work schedule the company weekend (Friday) applies and lateness is not computed; nothing is derived outside hire/end dates. Payroll will read AttendanceDay plus CONFIRMED exceptions only; exception decisions are final (accept/dismiss, leave, mission, confirm violation); a leave/mission decision creates a leave record only for an absence and otherwise just excuses the problem (a forgotten punch or check-out on a worked day is never booked as a day of leave); leave records excuse late/early on that day. Days inside a LOCKED/PAID payroll run are frozen (DB trigger); fingerprint imports keep the rows but skip those days. Morning status: one per site per day (last write wins), judged on capture time, late after 07:30 is allowed and marked; "no work today" needs a reason; silent sites raise SILENT_SITE at 07:35. Fingerprint import (CSV/XLSX): known column names (Arabic or English), punches read as Cairo wall clock, identical rows are one punch, punches ≤ 2 min apart are flagged duplicates (info only), the same file twice is refused, problems only are shown and they clear themselves when a later export completes the day. Passkey/biometric and IP rules are deferred to phase 9 (`attendance.requirePasskey` = false; IP + user agent stored).

### Phase 6 decisions (2026-11-29) — tasks, daily reports and media defaults, applied, **owner to confirm**

Details: `docs/plans/phase-6.md` §Defaults (Q1–Q17). Summary: owner and manager assign tasks (one site, one assignee — a site engineer of the site or a storekeeper — optional estimate line of the accepted version, contractor on site, expected quantity, client wording); recurring templates ("DAILY" or chosen weekdays) create the day's tasks at 00:30 and on first read in the field app. Engineers see and change their tasks only at a site they are checked in that day; finishing needs at least one photo unless the task says otherwise; "متعطلة" needs a reason; an engineer may add a task for themselves (flags the report, hidden from the client). The daily report is written before check-out (`attendance.checkoutRequiresReport` now true for site engineers): it links the day's tasks and photos, shows the materials issued that day from the ledger, and can be sent "مالحقتش" with a reason; flags (blocked, incomplete, late, attendance, over 1.2× expected quantity, repeated photo, photo outside the attendance time, self-added task) put it at the top of the nightly review, where clean reports are accepted together. A worked day without a report becomes MISSING at 02:00 (3-day catch-up; locked payroll days skipped); it can still be written within 2 days (late) or accepted by a reviewer only with an excuse. Reject needs a comment; the author never reviews their own report; reviewed reports and their tasks are frozen. Contractor work logs are written when a report is accepted. Payroll will read MISSING and REJECTED reports (with ids). Photos: the manager publishes selected site photos to the client with a caption (a card is added to the client chat); the client gets watermarked copies (TRUST mark + date) of approved photos of their own project only; unpublish/hide never delete files; ZIP downloads up to 200 photos; selfies are deleted after 12 months (rows kept); media, ZIP, gallery and feed answer 423 while the portal is locked. Each camera photo is its own offline item; chunked uploads and worker-built large ZIPs are follow-ups.

### Phase 7 decisions (2026-11-29) — custody, client finance, portal lock and chat defaults, applied, **owner to confirm**

Details: `docs/plans/phase-7.md` §Defaults (Q1–Q18). Summary: the accountant hands out and takes back custody cash; the engineer records each spend from the phone with a receipt photo, or "مفيش فاتورة" with a reason, on one of their sites and in a category from the settings list. The accountant approves or rejects spends in bulk (never their own); an approved spend becomes a project cost. Settling closes the period (no pending spends) and keeps opening/advances/spends/returns/closing. A negative balance means the office owes the engineer. Payments are recorded by the owner/accountant only and go to the client's oldest due invoice first; the rest stays as credit. Cash position = collected on the project's invoices − all project costs. The rules (negative position; an invoice more than 3 days overdue) only **suggest** a lock, at 02:30 and after each payment; the accountant locks with one click and picks the invoice shown to the client. The lock lifts itself when that invoice is fully paid, or by hand with a reason. A hidden "سماح مؤقت" of up to 30 days opens the portal without the client knowing. A dismissed suggestion comes back after 7 days. While locked, every portal page of the project shows only the invoice card (amount, due date, message, payment instructions, PDF, call). The client can accept or reject a submitted change order in the portal. Client chat: the client, site engineers, owners, managers and accountants; internal chat: staff only (storekeepers when on the project team). Messages can be edited or deleted for 15 minutes; owner and manager can delete others' messages. Staff may attach site photos; clients send text for now. Push goes to the site team (and the client) unless they were on the chat in the last minute or muted it. A row inside a closed settlement is never reversed: it is fixed with a new opposite transaction (a return for a wrong advance, an advance for a wrong spend). The accountant never moves, corrects or settles their own custody. Not built yet: a receipt upload and an editable allocation preview in the payment dialog, the position trend, client attachments, an offline outbox for field chat.

### Phase 8 decisions (2026-11-29) — payroll defaults, applied, **owner to confirm**

Details: `docs/plans/phase-8.md` §Defaults (Q1–Q24).

**The policy and the rules**

- Only the owner edits the policy, and every save is a new version.
- The day rate is the base salary ÷ 30; allowances are not part of it.
- Late arrival: within 15 minutes nothing is deducted; 16–30 minutes is ¼ day, 31–60 is ½ day, over 60 is a full day. Early leave uses the same tiers.
- Only exceptions the reviewer **confirmed** deduct (late, early leave, absence, missed location check). An absence is one day.
- Unpaid leave deducts each working day; annual, sick and mission leave are paid.
- A daily report that is missing or rejected deducts ¼ day, at most once per day.
- A missed location check deducts ¼ day.
- Overtime is paid at 1.5 × the hourly rate, only once someone else approves it. The manager or accounts records it, capped at the minutes after the end of the schedule.
- Incentives exist only if the owner adds one, and are paid only for a whole month.

**Who changes a payslip**

- The accountant may add manual lines (bonus, advance repayment, penalty, each with a reason) and a custody deduction up to the custody balance. The deduction becomes a custody return when the run locks.
- Nobody edits their own pay or salary, except the owner.

**Partial months and new staff**

- A partial month pays the calendar days employed; a full month is exactly the salary.
- A salary change splits the month at its date.
- Staff without the app are paid with an anomaly flag (no attendance recorded).

**The review chain and the 48 hours**

- The order is accountant → manager → owner. The manager or owner can send the run back with a comment, and open comments block the next step.
- Any data changed after the compute forces a recompute.
- The owner's approval freezes the month's attendance, reports, leave, overtime and salaries. It opens a **48-hour window** in which employees see their payslip (المزيد → قسيمة المرتب, and as a PDF) and can dispute a line.
- The accountant can adjust the line during the window, carry the difference to next month, or reject the dispute. The run then locks by itself.
- A negative net blocks both the review and the lock.
- More than 5 days of disciplinary deductions in a month is flagged; nothing caps it automatically.

**To confirm with the owner**

- Payout stays on day 2 of the following month (`payroll.payoutDay`). Can the reviews and the 48-hour window finish before the 2nd?
- Should the 48 hours be the managers' editing time (as the meeting suggests) rather than the employees' dispute window?

### Phase 9 decisions (2026-11-29) — dashboards, notifications, settings and operations defaults, applied, **owner to confirm**

Details: `docs/plans/phase-9.md` §Defaults (Q1–Q17).

**Dashboards**

- The owner's strip shows active projects, collected and spent this month, receivables, the pipeline (sent estimates) and today's open attendance exceptions.
- "Collected" means payments allocated to project invoices, by the Cairo date they were received. Credit not yet allocated does not count. "Spent" means every project cost entry.
- A project is "at risk" when any of these holds:
  - its position is negative;
  - it has an overdue invoice;
  - it has a pending stock variance;
  - no morning status came in today;
  - its planned end has passed and it is not handed over;
  - its portal is locked.
- The owner sees the 5 largest pending variances, with no amount threshold.
- What is owed to contractors can't be computed: work logs hold quantities, not prices. The accountant sees this month's contractor payments instead.

**Notifications**

- Approvals and attendance notifications can't be turned off. The other groups can be muted in-app and for push.
- The bell refreshes every minute.
- Read notifications are kept 180 days.

**Dashboards: who sees what**

- The owner sees every board.
- The manager sees the approvals inbox, today's sites and overdue client follow-ups. The manager does not see the company cash position or each project's position.
- The accountant sees the accounts board.

**Settings and audit**

- Money settings belong to the owner and the accountant: supervision %, finance, payroll, and the attendance and custody rules that change pay or a cash control (late grace, travel counted as work and its cap, the custody receipt photo). The other settings belong to the owner and the manager.
- A holiday can't be added or removed inside a payroll month the owner already approved.
- Only the owner sees the before/after details in the audit log.
- Document numbering and the logo are not editable yet.
- Excel export of every table is not built. The owner should name the tables that need it.

**Operations**

- Backups run every night, with a copy offsite. At most one day of data can be lost. A weekly test restore runs automatically, and the owner is alerted when a backup or a test restore is overdue.
- Production starts empty, with the reference data and one owner account. Old spreadsheets are not imported.

**To confirm with the owner**

- Which offsite storage provider holds the backups.

### Business-logic and money audit (2026-12-20) — defaults applied, **owner to confirm**

Found by testing every stored figure and rule against the specs; each one has a test that failed before the change. Where the spec was silent, the default below was applied.

**Corrections that follow from the specs (no new rule)**

- Paying the amount on the portal lock card opens the portal: with no chosen split, a payment goes first to the invoice an active lock shows, then oldest due first (it used to go to an older invoice and leave the portal locked).
- The client portal shows each project its own share of a payment, not the whole payment.
- Credit left on a payment can return to an invoice that payment already paid part of (after another payment on it is voided).
- An open lock suggestion shows today's open amount and days overdue.
- The owner and the other accountants get the "payment recorded" notification (it was defined and never sent).
- A material returned by workers to an emptied store comes back at the value it was issued for (it came back at 0). The cost on a variance request is the delivery's own cost (the estimate's price was used). An approved overrun stays visible on the store tab.
- The hourly and overtime rates multiply first and divide once (one piastre could be lost in 1 of 10,000 at an exact half).
- A payment term of 0% never gets a negative amount from the rounding remainder.
- "12,5" or "0,500" typed as a number is refused instead of being read as 125 or 500; "1,250" and "١٬٢٥٠" still mean 1250.
- A lone check-out with no check-in is an incomplete day, not a late arrival at the check-out time.

**Defaults applied where the spec was silent**

- Change orders: all the removals from one estimate line (approved orders plus the order being edited or approved) can never exceed the line's quantity; an order that does is not sent to the client. A catalog item with no price in the project's region needs a typed price; it is never added at 0.
- An estimate past its validity date cannot be recorded as accepted; send a new version.
- Payroll: a confirmed absence on a weekend, a holiday or a day the employee attended is not deducted (it is flagged for the accountant). A session a manager closed by hand, like one the system closed, is not a real check-out for overtime. The owner cannot approve a month before its last day has ended.
- The planned unit cost of a material averages only the estimate lines where the company buys it.
- Custody: a spend is refused on a site that has not started or is closed; a handed-over site still takes spends until it is closed. A project with a spend waiting for review cannot be closed.

**Questions the audit raised (nothing was changed; the owner decides)**

1. Late grace: the setting `attendance.graceLateMin` is never read; the grace on each work schedule (which a manager can edit) is what counts. Which one should rule?
2. Work on a weekend or a holiday is never paid as overtime. The meeting notes suggest it should be. At which rate?
3. Unpaid and sick leave cannot be recorded: an absence resolved as leave is always paid annual leave.
4. Is there a limit on deductions in one day or one month?
5. An approved change order does not change the contract value or the payment schedule. Should it add a payment milestone or an invoice?
6. Contractor payments have no agreed total and no "still due" figure, so nothing stops paying more than agreed.
7. Client credit is not applied by itself to the next invoice, and a client who paid in advance can still get a lock suggestion for a negative position.
8. A return to the supplier is valued at the store average, not at the price of the delivery it came from.
9. A count adjustment that adds stock adds stock value with no project cost. Is that right?
10. A manual custody return can be larger than the balance (the office then owes the engineer). Allowed?
11. After the accountant opens the portal by hand, the same suggestion can come back the next night. Snooze it as a dismissal does?
12. An employee who left with a negative carried adjustment blocks the whole payroll run until it is cleared.
13. A draft estimate keeps its old prices when the project's region changes.
14. The margin report counts free-text and pass-through lines as 100% margin.
15. Should quantities and prices have a sanity limit (a typo of 888,888 tons is accepted today)?

### Completion (2026-12-23) — defaults applied, **owner to confirm**

Every gap left in the phase-1 specs was built. Where a spec was silent, the default below was applied.

**Estimates and quotations**

- A client is needed to send an estimate, not to draft it. Once a version was sent, its client never changes; for another client the estimate is copied, and the copy takes today's prices.
- Staff record the client's decision (no acceptance in the portal). The acceptance note and file are kept on the version. An expired estimate is never extended; a new version is made. There is no version comparison screen.
- The reason of a discount is never on a quotation PDF. On an estimate PDF it shows only when ticked; versions sent before this change keep showing it.
- With `crm.requirePaidEstimateQuotation` on, one paid invoice of an estimate-preparation quotation unlocks that client for good. A zero-price preparation quotation that was accepted counts as paid (**question**).
- A new version of a sent quotation replaces it when it is sent. A cancelled draft frees its visit.

**Stock, supplier bills and contractors**

- A receipt needs a photo or a written reason; a write-off always does. The site engineer or storekeeper signs receipts and issues (`inventory.requireSignature`, on). Field roles never see or enter a price.
- No purchase orders: an approved request leads straight to the receipt.
- A supplier bill (`/finance/bills`) corrects the cost of receipts; paying suppliers and their balances are not tracked. Its lines may add up to less than its total, never more. It can be recorded on a handed-over or closed site.
- When the supplier took goods back by the bill's date, the bill is taken to charge for what stayed (**question**: do suppliers bill the full delivery and give a separate credit note?).
- The store is valued at the moving average as if the billed price had been known from the first day. Goods given out without a price come back at 0 until they are billed.
- A contractor payment that is not cash needs a receipt, and a receipt proves one payment only.
- A project cannot be cancelled while it has a supplier delivery that was not reversed, an issued or draft invoice, stock, cost, or a pending request or spend. Cancelling closes its open tasks and change orders and removes its uninvoiced milestones.

**People, attendance and payroll**

- Late grace comes from the work schedule (`attendance.graceLateMin` and `attendance.requirePasskey` were removed).
- Leave has types (annual, sick, unpaid, mission) and counts working days only; one record covers at most 92 days. A manual day needs a reason, and nobody but the owner corrects their own.
- Only a person's first phone is approved by itself. Revoking a phone signs the person out everywhere.
- Trust flags can still be decided after a payroll run is approved; they never touch a payslip.
- Overtime after a corrected day is capped at the corrected time, measured against the employee's current schedule (**question**: a schedule changed before the run is computed changes past days too). Morning jobs follow the settings' hour.
- A payroll run that was never approved can be deleted, comments included. The owner sees their own payslip and cannot dispute it.
- An employee who changes role leaves the sites of the old role; the last engineer of a running site must be replaced first.

**Finance, custody and portal**

- A transfer, InstaPay or cheque needs a receipt; cash and online do not. A payment plan above or below the contract is shown, never refused.
- An edited spend is not decided from a page opened before the edit. A receipt proves one spend.
- The client downloads the summary PDF of an estimate only. While a project is locked, only the invoice on the lock card opens; documents without a project close too. An accepted estimate follows its own project's lock.
- Client files can be hidden, never deleted.

**Platform**

- Address search on the project map uses OpenStreetMap; only the typed text is sent. `GEOCODER_URL=off` switches it off.
- The company logo is not editable in settings. Excel exports hold up to 5,000 rows and follow the page's permission and filters.

### Client estimate layout (2026-11-29) — from the company's current files, applied

Source: the owner's current estimate files ("مقايسة سباكة وعزل - م احمد قمحاوي.pdf", "محارة.xlsx"), shared during phase 7. The client PDFs now follow that layout: landscape detailed sheet with the columns م · بيان الأعمال · الوحدة · الكمية · الفئة · إجمالي · ملاحظات; sections headed "أولاً : … / ثانياً : …" with lines numbered inside each section and a "إجمالي <القسم>" row; totals worded "الإجمالي العام للبنود" → "مستحق نسبة الإشراف (n%)" (hidden when the version charges 0 %) → "الإجمالي العام للمقايسة"; footer with "تاريخ تحرير المقايسة" (dd/mm/yyyy), "اسم العميل", "عنوان الموقع", "اشتراطات عامة" (one bullet per line of the version's terms) and the highlighted line "شركة TRUST For Construction & Decoration هي صاحبة الحق في تمديد صلاحية العرض أو تعديل الأسعار" (setting `estimate.pdfFooterNote`). The summary PDF adds "نسبة البند" per section (as in their "جدول إجمالى القيم"). New per-line **client note** (`EstimateLine.clientNote`, the "ملاحظات" column) with a one-tap insert of their usual sentence "السعر يختلف بناءً على تعديل اختيار الخامات من قبل العميل أو المهندس المسئول" (setting `estimate.materialsNote`). Defaults taken from the same files: `estimate.defaultTerms` = their three general terms; `estimate.validityDays` = 90 ("سارية لمدة 3 شهور"). Owner to confirm: the company name on PDFs (their files say "TRUST For Construction & Decoration"; the system setting `company.name` says "TRUST للمقاولات والتصميم الداخلي"), and whether the area-based cost-per-m² summary of their tower sheet ("تنسيب المساحات") is needed.
