# estimates — المقايسة

Spec: `docs/modules/03-estimates-boq.md`; plan and defaults: `docs/plans/phase-2.md`.

- **Writes** in `service.ts` only: lock the version (`FOR UPDATE`) → write → `recomputeTotals` (money.ts) → bump `editRevision`
  → audit (money/lifecycle actions). Lock order: Estimate → version → sibling versions (sorted id) → lines → Client
  (`crm.advanceStageInTx`: sent → ESTIMATE, accepted → CONTRACT); `nextNumber` last.
- **Pricing**: `priceCatalogLine` calls `catalog/resolve.ts` inside the transaction and snapshots costs, `laborRateId`,
  `catalogItemRevision` and BOM rows (`materialPriceId`). Drafts never re-price silently: `getDrift` shows the banner,
  `refreshPrices` re-prices on request (overrides kept). Optional components are not snapshotted.
- **Lifecycle**: DRAFT → `submitForReview` (approval request ESTIMATE_VERSION, handler in `approval.ts`) → APPROVED_INTERNAL
  → `sendVersion` (needs a client; ONE update: status SENT + sentAt + contentHash + validUntil; older
  SENT/REJECTED/EXPIRED → SUPERSEDED; queues the two client PDFs in the same transaction)
  → `recordClientDecision` (STAFF_RECORDED; ACCEPTED is final → change orders, phase 4). `returnToDraft` from review/approved.
  DB triggers freeze IN_REVIEW/APPROVED_INTERNAL/sent versions (423) and enforce the transitions.
- **New version** copies the latest version verbatim; templates/copies re-price and drop catalog-line overrides. A line
  of an archived contractor is re-priced without one; a line that can't be re-priced (archived item) keeps its old
  costs without the hand price. `createEstimate` returns `keptOldPrices` / `lostContractor` and the screen says so.
- `contentHash` (`hash.ts`) = canonical JSON at column scales; `snapshotOf(versionId)` feeds it and the freeze tests.
- **Header**: `updateHeader` edits a draft (title, client, region, area, validity, terms, notes; templates: title and
  region), with `expectedRevision`. The client lives on the estimate: once any version was sent to a client, no draft
  can change or clear it (`CLIENT_ALREADY_SENT`; copy to a new estimate). Every write of `Estimate.clientId` goes
  through `createEstimate`, `updateHeader` or `setEstimateClient`; keep it so. Giving a client where there is none is
  refused once a project was made from the estimate. Past the draft, `setEstimateClient` gives a client **once**, only to an estimate that
  has none and no project.
- **Estimate preparation** (`prep.ts`): PAID (a paid invoice of an ESTIMATE_PREP quotation, or a free one accepted),
  UNPAID or NONE. With `crm.requirePaidEstimateQuotation` on, attaching an unpaid client (create, draft edit, set
  client) is refused except to the owner.
- **Discount reason** is internal: a client PDF prints it only when `discountReasonOnPdf` was ticked.
- **Decision**: evidence must be a media asset of the estimate's client; the note goes to
  `decisionNote` (accepted) or `rejectedReason`, set once with the decision. Past `validUntil` a version cannot be accepted: new version.
- **Editor**: the grid's decisions (paste, save a quantity, reorder) are pure functions in
  `components/editor/grid-logic.ts`. A field is saved on every way of leaving it; a failed save keeps the typed value.
- **Reads** (`repo.ts`): lists and pickers search with `idsMatching` (Arabic-tolerant). `getEditor` hides cost split, contractors and margin without `estimate.viewInternalCosts`.
- **PDF**: `pdf-data.ts` reads stored rows only; templates in `src/pdf/templates/estimate.tsx`; rendered by the worker
  (`pdf.render`), served by `/api/pdf/estimate/:versionId?variant=` (variant permission checked per download).
  Sent versions are cached by `contentHash`, drafts by a hash of everything they print. The editor's PDF button opens
  `estimate.defaultPdfVariant`. Client layouts print the number and version in the footer block.
- Tests: `__tests__/totals.test.ts` (golden + fast-check), `grid-logic.test.ts`, `estimates.int.test.ts`,
  `completion.int.test.ts` (starts pg-boss to check the queued PDFs), `fixes.int.test.ts`, `src/pdf/__tests__/estimate.pdf.test.ts`,
  `e2e/estimates.spec.ts`.
