# Phase 2 — Estimates + PDF: plan

> Produced by the `spec-planner` agent on 2026-11-29. Defaults below are applied (owner to confirm, `docs/00-requirements.md` §5 "Phase 2 decisions").

## Gaps found

1. No approval engine yet → build a minimal `src/modules/approvals` (request / decide / cancel, registry of subject handlers) and the `/approvals` inbox.
2. IN_REVIEW / APPROVED_INTERNAL versions are not frozen in the DB → extend `assert_estimate_version_editable`; "return for changes" moves the header back to DRAFT; send re-checks the approved hash.
3. `validUntil` / `priceListAsOf` must be written in the same UPDATE that sets `sentAt` + `contentHash`.
4. ACCEPTED is final → "new version" refused after acceptance (change orders, phase 4).
5. Decision provenance missing → `decisionChannel` (STAFF_RECORDED / PORTAL), `decisionRecordedById`, `rejectedAt`, `decisionEvidenceAssetId`.
6. BOM roll-up uses `bomRollup` (round once), `EstimateLineComponent.totalQty` is display only.
7. Drafts store the last resolved values; drift is detected on load and shown as a "refresh prices" banner — never silent re-pricing.
8. `missingPrice` = missing material price OR missing labour (UI tells them apart).
9. CHECKs from STATUS: discount ≥ 0, non-empty reasons.
10. Staff recording a client decision → new permission `estimate.recordClientDecision` [O, M].
11. Client picker + minimal quick-create (full CRM in phase 3).
12. PDF fonts vendored under `public/fonts/` and inlined as base64.

## Defaults (owner to confirm)

| #   | Topic               | Default                                                                                                                  |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Q1  | Client decision     | Staff (O/M) record it in phase 2 with channel + optional evidence; portal accept in phase 7                              |
| Q2  | Validity            | `validUntil = workDate(sentAt) + estimate.validityDays` (14), editable on the draft; nightly job SENT → EXPIRED          |
| Q3  | Templates           | `Estimate.kind = TEMPLATE`, no number, one DRAFT version, never sent; starting from it re-prices at the new region/date  |
| Q4  | Copy vs new version | Copy/template: re-price live, drop overrides (flagged). New version: copy snapshots and overrides, show the drift banner |
| Q5  | Margin (internal)   | grand total − tax − Σ round2(qty × (materials + labour)) and %                                                           |
| Q6  | Tax                 | `taxPct = 0`, hidden until the owner asks for VAT                                                                        |
| Q7  | Custom lines        | Allowed ("بند حر"): description, unit, price, through the override path (reason required)                                |
| Q8  | Payment terms       | Optional; must sum to 100; defaults from setting `estimate.defaultPaymentTerms` (30/30/30/10)                            |
| Q9  | Numbering           | `EST-<CairoYear>-0001` at creation; numbered estimates never deleted                                                     |
| Q10 | Client picker       | Existing clients (leads = `stage LEAD`) + quick-create                                                                   |
| Q11 | Draft PDFs          | Allowed with a "مسودة" watermark                                                                                         |
| Q12 | Accountant PDFs     | client variants + materials list; internal costing needs `estimate.viewInternalCosts`                                    |
| Q13 | Page numbers        | "صفحة ١ من ٣" with Arabic-Indic digits                                                                                   |

## Schema delta (`phase2_estimates`)

CHECKs (discount ≥ 0, override ≥ 0, non-blank reasons, snapshot costs ≥ 0); partial unique "one open version per estimate"; `EstimateVersion.editRevision` (optimistic concurrency → 409); decision provenance columns + trigger rewrite; pre-send freeze; job `estimates.expire`; permission `estimate.recordClientDecision`; setting `estimate.defaultPaymentTerms`.

## Service API

- create from blank / template / copy; header update (supervision, discount + reason, notes, terms, validity); sections (add, from categories, rename, reorder, delete).
- lines: add (returns bundle suggestions), custom line, update (qty / contractor / client-supplied / section), paste quantities, delete, duplicate, override + clear override, bundles, `recomputeTotals(tx, versionId)`.
- drift + refresh prices (DRAFT only), payment terms, save as / delete template.
- lifecycle: submit for review → approvals → send (lock estimate → version → siblings; one UPDATE with status, sentAt, contentHash, validUntil, priceListAsOf; siblings → SUPERSEDED; enqueue PDFs in the tx) → next version (refused after ACCEPTED) → record client decision → expire job.

Lock order: Estimate → version → sibling versions (sorted id) → lines → `nextNumber` last. PDFs render outside the transaction.

## UI

Estimates list, new dialog (blank / template / copy), editor `/estimates/[id]/v/[n]` (keyboard grid: roving focus, RTL-aware arrows, Tab, Enter adds the next row with the item combobox open, paste a quantity column, Ctrl+D duplicate), sticky totals panel, margin panel (internal), override dialog, flags, bundle chip, refresh banner, payment terms editor, header bar with status / version switcher / actions, templates page, approvals inbox.

## PDF

`src/pdf/` layout + 4 templates (client-summary, client-detailed, internal-costing, materials-list), fonts inlined, Playwright Chromium in the worker (`pdf.render`), stored via `StorageDriver`, `MediaAsset` upserted by storage key, `pdfAssetIds` updated in a short transaction; download route `/api/pdf/[kind]/[id]?variant=` checks the variant permission every time.

## Tests first

| Acceptance                                 | Test                                                                                            | Level      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------- |
| Totals (Decimal)                           | golden fixtures + fast-check property tests on the calculator                                   | unit       |
| Persisted totals = calculator              | random service edits                                                                            | int        |
| Price change after send does not change v1 | freeze test (rows, hash, PDF data deep-equal) + raw SQL attacks → `immutable:`                  | int        |
| BOM roll-up                                | `bomRollup` of accepted version = Σ qty × qtyPerUnit × (1+waste)                                | int + unit |
| Arabic PDF                                 | render 4 variants, text has "صفحة ١ من", client variants have no cost/contractor/margin strings | pdf        |
| Review / send / authz                      | send without approval 409, edit in review 423, accountant internal-costing 403                  | int        |
| Keyboard flow                              | template → add lines with Enter → paste quantities → override → submit → approve → send         | e2e        |

## Demo

See `docs/demos/phase-2.md`.
