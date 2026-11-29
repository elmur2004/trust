# Phase 3 — CRM + quotations: plan

> Produced by the `spec-planner` agent on 2026-11-29. Defaults applied (owner to confirm, `docs/00-requirements.md` §5 "Phase 3 decisions").

## Gaps

1. `QuotationStatus` has no PAID: "paid" is derived from the invoice.
2. Quotations had no DB guards, no `contentHash` / `editRevision` / bill-to snapshot.
3. Invoices had no discount column; no CHECKs on negative quotation/invoice lines or totals.
4. A zero-total invoice would pass the status CHECK → refused in the service.
5. Stage history only in free-text activities → new `ClientStageChange` table for monthly conversion.
6. `SiteVisit.status` is a string; `engineerId` / `ownerUserId` soft refs; `Service` has no code.
7. Visit photos need a minimal internal upload (full media pipeline in phase 6).

## Defaults (owner to confirm)

| #   | Topic                     | Default                                                                                                                                                                                            |
| --- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Invoices                  | Phase 3, basic: accepting a non-zero quotation creates a DRAFT invoice; issuing needs `finance.manage` [O, A], assigns `INV-YYYY-NNNN`, quotation → INVOICED. Payments/allocations/void in phase 7 |
| Q2  | Quotation numbers         | `QUO-YYYY-NNNN` on create; quotations are never deleted                                                                                                                                            |
| Q3  | Client code               | `CL-YYYY-NNNN` (`CLIENT-<year>` sequence; the seed bumps it past existing codes)                                                                                                                   |
| Q4  | Auto stage                | Forward only, never out of LOST: visit scheduled → VISIT, quotation sent → QUOTATION, estimate sent → ESTIMATE, estimate accepted → CONTRACT, project started → EXECUTION, handover → HANDOVER     |
| Q5  | LOST                      | Reason from a list (price, no reply, competitor, postponed, other) + note; reopen by picking a stage                                                                                               |
| Q6  | Kanban drag               | `client.manage` only; any move LEAD…CONTRACT (audited); EXECUTION/HANDOVER are project-driven (409); LOST asks for the reason                                                                      |
| Q7  | Visits                    | Free visits have no quotation; paid visits offer "اعمل كوتيشن" prefilled with the visit service                                                                                                    |
| Q8  | Start estimate            | Soft warning when the client has no accepted estimate-preparation quotation (hard gate setting, default off)                                                                                       |
| Q9  | Revising a sent quotation | Duplicate as a new draft; sending it marks the old one REJECTED "replaced by …"                                                                                                                    |
| Q10 | Discount                  | ≤ subtotal, reason when > 0, copied to the invoice                                                                                                                                                 |
| Q11 | Service prices            | Visit 500 (free toggle), estimate preparation 1,500, consultation 1,000, 2D 100/m², 3D 250/m²                                                                                                      |
| Q12 | Visit photos              | Internal image upload (magic bytes, 10 MB)                                                                                                                                                         |
| Q13 | Invoice due date          | `finance.invoice.dueDays` = 7                                                                                                                                                                      |

## Schema delta (`phase3_crm_quotations`)

`ClientStageChange`, `VisitStatus`, `LostReason`; Client (`lostReasonCode`, `stageChangedAt`, `createdById`, owner FK, LOST ⇔ reason); SiteVisit (enum status, `quotationId`, `cancelReason`, timestamps, engineer FK, DONE ⇔ doneAt); Service (`code`, `sortOrder`, price ≥ 0, free ⇒ 0); Quotation (`updatedAt`, `editRevision`, `contentHash`, `discountReason`, `sentById`, decision columns, `replacedById`, bill-to snapshots); QuotationLine `basisSnapshot`; Invoice `discount`. Raw SQL: money CHECKs, status CHECKs, quotation freeze trigger (insert DRAFT; after SENT only status/decision/pdf/replacedBy; forward transitions; no delete), line guard (parent DRAFT, parent locked FOR NO KEY UPDATE).

## Tasks

T1 migration + seed · T2 `quotationTotals` · T3 permissions (`service.manage`) · T4 clients service/repo · T5 stage machine (`advanceStageInTx`) · T6 estimate hooks (sent → ESTIMATE, accepted → CONTRACT; lock order Estimate → version → Client) · T7 visits + upload · T8 services price list · T9–T10 quotations (drafts, send, decision, duplicate, expire job) · T11 invoices from quotations (draft, issue) · T12 quotation/invoice PDFs · T13–T15 UI (`/clients` Kanban + table + profile, `/visits`, `/quotations`, `/settings/services`, `/finance/invoices`) · T16 pipeline stats + overdue next actions · T17 quotation portal DTO.

## Tests first

Stage rules (unit, table-driven) · event hooks (int) · numbering gapless (int) · quotation totals golden + fast-check (unit) · sent quotation frozen 423 (int) · accept → draft invoice, issue → INVOICED, manager issue 403 (int) · expiry (int) · pipeline stats per Cairo month (int) · authz (int) · lead → visit → quotation PDF < 3 min (e2e) · Kanban (e2e).

## Demo

See `docs/demos/phase-3.md`.
