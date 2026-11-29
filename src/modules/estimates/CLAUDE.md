# estimates — المقايسة

Spec: `docs/modules/03-estimates-boq.md`; plan and defaults: `docs/plans/phase-2.md`.

- **Writes** in `service.ts` only: lock the version (`FOR UPDATE`) → write → `recomputeTotals` (money.ts) → bump `editRevision`
  → audit (money/lifecycle actions). Lock order: Estimate → version → sibling versions (sorted id) → lines → Client
  (`crm.advanceStageInTx`: sent → ESTIMATE, accepted → CONTRACT); `nextNumber` last.
- **Pricing**: `priceCatalogLine` calls `catalog/resolve.ts` inside the transaction and snapshots costs, `laborRateId`,
  `catalogItemRevision` and BOM rows (`materialPriceId`). Drafts never re-price silently: `getDrift` shows the banner,
  `refreshPrices` re-prices on request (overrides kept). Optional components are not snapshotted.
- **Lifecycle**: DRAFT → `submitForReview` (approval request ESTIMATE_VERSION, handler in `approval.ts`) → APPROVED_INTERNAL
  → `sendVersion` (ONE update: status SENT + sentAt + contentHash + validUntil; older SENT/REJECTED/EXPIRED → SUPERSEDED)
  → `recordClientDecision` (STAFF_RECORDED; ACCEPTED is final → change orders, phase 4). `returnToDraft` from review/approved.
  DB triggers freeze IN_REVIEW/APPROVED_INTERNAL/sent versions (423) and enforce the transitions.
- **New version** copies the latest version verbatim; templates/copies re-price and drop catalog-line overrides.
- `contentHash` (`hash.ts`) = canonical JSON at column scales; `snapshotOf(versionId)` feeds it and the freeze tests.
- **Reads** (`repo.ts`): `getEditor` hides cost split, contractors and margin without `estimate.viewInternalCosts`.
- **PDF**: `pdf-data.ts` reads stored rows only; templates in `src/pdf/templates/estimate.tsx`; rendered by the worker
  (`pdf.render`), served by `/api/pdf/estimate/:versionId?variant=` (variant permission checked per download).
- Tests: `__tests__/totals.test.ts` (golden + fast-check), `estimates.int.test.ts`, `src/pdf/__tests__/estimate.pdf.test.ts`,
  `e2e/estimates.spec.ts`.
