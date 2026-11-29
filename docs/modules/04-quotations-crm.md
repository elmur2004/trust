# M3 + M4 — Quotations, services and client pipeline (الكوتيشنز ومتابعة العملاء)

## Services price list
`Service` (settings): site visit, estimate preparation, consultation, design 2D, design 3D. Each has a pricing basis: `FIXED`, `PER_M2`, `PER_VISIT`, and a default price; can be marked free.

## Quotation
- Created for a client/lead with one or more service lines (qty × price), optional discount, validity, terms.
- Statuses: draft → sent → accepted → invoiced → paid / rejected / expired.
- PDF with the TRUST template (`quotation` template).
- Accepted quotation creates an invoice (M10). Paying an estimate-preparation quotation unlocks "start estimate" for that client.

## Client pipeline (Kanban + table)
Stages: `LEAD → VISIT → QUOTATION → ESTIMATE → CONTRACT → EXECUTION → HANDOVER`, plus `LOST` with reason.
- Stage changes automatically from events (visit scheduled/done, quotation sent, estimate sent, estimate accepted, project started, project handed over) and manually by drag.
- Client card: name, phones, region, address, source (Facebook, referral, Instagram…), assigned salesperson/engineer, next action + due date, notes, files.
- Visits: scheduled visits with date, engineer, address/location pin, outcome notes, photos; free or paid.
- Activity timeline on each client: every quotation, estimate, call note, visit, payment.
- Reminders: overdue next actions appear on the manager dashboard.

## Acceptance
- A lead can go from creation → visit → quotation PDF in under 3 minutes.
- Pipeline counts and conversion rates per stage per month are available to the owner dashboard.
