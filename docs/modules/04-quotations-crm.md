# M3 + M4 — Quotations, services and client pipeline (الكوتيشنز ومتابعة العملاء)

## Services price list

`Service` (settings): site visit, estimate preparation, consultation, design 2D, design 3D. Each has a pricing basis: `FIXED`, `PER_M2`, `PER_VISIT`, and a default price; can be marked free.

## Quotation

- Created for a client/lead with one or more service lines (qty × price), optional discount, validity, terms.
- Statuses: draft → sent → accepted → invoiced → paid / rejected / expired.
- PDF with the TRUST template (`quotation` template).
- "Paid" and "part paid" are read from that invoice, never stored; the list, the quotation and the client profile show them and the list filters by them.
- "New version" of a sent quotation: a draft that remembers its original (`versionOfId`). Sending it replaces the original in the same transaction if it is still only sent; if it was accepted, rejected, expired or replaced meanwhile, the draft says so and is sent as a separate offer (confirmed first when the client may hold a live one).
- A draft made by mistake is discarded (`CANCELLED`): its number stays used, it is hidden from the list unless filtered for, and the visit it was made from is free again.
- Each line shows its service's unit (fixed, m², visit) on screen and on the PDF, and the PDF prints the status.
- Accepted quotation creates an invoice (M10). Paying an estimate-preparation quotation unlocks "start estimate" for that client.

## Client pipeline (Kanban + table)

Stages: `LEAD → VISIT → QUOTATION → ESTIMATE → CONTRACT → EXECUTION → HANDOVER`, plus `LOST` with reason.

- Stage changes automatically from events (visit scheduled/done, quotation sent, estimate sent, estimate accepted, project started, project handed over) and manually by drag. A LOST mark put by mistake on a client with a running (or handed over) project is taken back to that stage.
- Client card: name, phones, region, address, source (Facebook, referral, Instagram…), assigned salesperson/engineer, next action + due date, notes, files.
- Visits: scheduled visits with date, engineer, address/location pin, outcome notes, photos; free or paid.
  The assigned engineer or designer sees their visits on the phone (name, mobile, address, pin, visit notes) and marks
  them done with the outcome and photos; they see nothing else of the client card.
- Activity timeline on each client: every quotation, estimate, call note, visit, payment.
- Reminders: overdue next actions appear on the manager dashboard.

## Acceptance

- A lead can go from creation → visit → quotation PDF in under 3 minutes.
- Pipeline counts and conversion rates per stage per month are available to the owner dashboard.
