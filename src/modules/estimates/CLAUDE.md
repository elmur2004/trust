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
- **New version** copies the latest version verbatim; templates/copies re-price. A copy of an estimate drops the
  overrides of catalog lines (agreed with one client); a template's are the office's and stand (`officePrices`) until the
  item's fixed price changes. A line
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
- **PDF**: `pdf-data.ts` reads stored rows only; `src/pdf/templates/estimate.tsx` (internal and materials) and
  `estimate-client.tsx` (the client's two: cover, at a glance, sections, closing sheet); rendered by the worker
  (`pdf.render`), served by `/api/pdf/estimate/:versionId?variant=` (variant permission checked per download).
  Sent versions are cached by `contentHash`: the file made when it was sent stays. Drafts by a hash of everything they
  print + `DESIGN` in `src/pdf/keys.ts` (raise it with a change of the templates). The editor's PDF button opens
  `estimate.defaultPdfVariant`. `src/pdf/plan.ts` lays the rooms out for the cover (pure), `plan-drawing.tsx` draws them,
  `lead.ts` splits a line's wording into how it is counted, its name and the rest.
- **Pictures** (`photo-service.ts`; `/api/estimates/:versionId/photos`): `EstimatePhoto`, `sectionId` null = the cover
  (one; partial unique index). Client variants only. In the content hash; copied by a new version and from a template,
  never into another client's copy.
- **Take-off**: `takeoff.ts` (pure: measures of rooms, totals of sheets, rule, pasted rows) is shared by the screen
  (`components/takeoff-model.ts`, `components/takeoff/`) and the server; `takeoff-core.ts` writes measured quantities
  inside a transaction (`applyTakeoff`; `typedOver` = when a typed quantity counts as the person's own);
  `takeoff-service.ts` saves the page. Whatever changes a source (rooms, sheets, rules, header area) asks
  `measuredLines` before, calls `applyTakeoff` with the answer (a line that lost its source goes to zero), then
  `recomputeTotals`.
- **Another apartment**: `forgetApartment` takes the rooms, the sheets' rows and the extras out of a copy for another
  client (or of an estimate that had none) and out of a template saved from an estimate, and zeroes what they gave;
  `zeroMeasured` also empties every metre, when a take-off file comes with it. Notes to the client stay behind too
  (`copyContent`, `clientNotes`). Anything new that describes one client's apartment or speaks to them belongs in one
  of the two, and in `isMadeForClient`.
- **Measure sheets**: `EstimateMeasureSheet` + rows; the unit says which sizes count (`sizesOf`), a size it has no place
  for is refused. A line points at its sheet (`measureSheetId`, composite FK to its own version); copies map the ids.
- **Floors**: `EstimateRoom.level` groups the rooms on the page; "× n" of a floor is `floors`, the same on all its rooms
  (one map in the page's form). `count` is how many identical rooms one floor has.
- **Guesses** (`suggest.ts`, `room-words.ts`; pure): `suggestRule` for one line from its words, unit and rooms;
  `suggestRules` for all the lines of an estimate, which share the surfaces out (a floor is tiled once): use it wherever
  the other lines are known, and `suggestRule` alone for an item of the catalog. `suggestSheets` pairs lines with sheets,
  one to one, round after round, and leaves a tie to the person; only a list of the doors serves several lines. Only the
  page and the import apply them. New words go in the lists there, with a test. `components/floor-notes.ts` says which
  floors are in two lines or in none. Names are read through `remembered` (`src/lib`): never change what they return.
- **Import** (`import/parse.ts` and `import/items.ts` pure, `import/service.ts` writes; `/api/estimates/import`):
  `itemsOfSheet` says which catalog item each line is (the same words at two prices are two items); headings are prioritised lists of
  regexes; files are opened by `lib/xlsx-read.ts` only (unpacked size and ranges are capped); the preview and the write
  parse the same file again, so nothing the browser sent back is trusted but the rows to leave out (`leave`). One route reads both kinds of workbook and says
  which it is. A take-off file (`takeoff-tables.ts` finds the tables, `takeoff-parse.ts` reads them) becomes rooms, sheets
  and `checks` (totals the file got wrong); it writes nothing: the take-off page saves what it shows.
- **Client purchases** (`purchases/`): papers per estimate, matched to lines by `lineKey`. `sync.ts` rewrites
  `clientMaterialsCost` of the draft's lines, never of a sent version, and marks them `clientMaterialsFromPapers` so that a
  paper gone from a line takes its money with it. Every way back to DRAFT goes through `reopen`. Not billed, not a project cost.
- **Compare** (`compare.ts`, pure) and **Excel** (`xlsx.ts`, live formulas; `xlsx-book.ts` the look and the page breaks,
  `xlsx-takeoff.ts` the rooms and the internal copy's measure sheets): both read stored rows.
- `contentHash` gets new fields only when they are set, so versions sent earlier keep their hash (golden test).
- Tests: `__tests__/totals.test.ts` (golden + fast-check), `import-items.test.ts`, `grid-logic.test.ts`, `estimates.int.test.ts`,
  `takeoff.test.ts`, `takeoff-model.test.ts`, `suggest.test.ts`, `floor-notes.test.ts`, `import-parse.test.ts`,
  `import-takeoff.test.ts`,
  `compare.test.ts`, `fast-estimate.int.test.ts`, `measure-sheets.int.test.ts`, `photos.int.test.ts`,
  `completion.int.test.ts` (starts pg-boss to check the queued PDFs), `fixes.int.test.ts`,
  `src/pdf/__tests__/{estimate.pdf,plan,lead}.test.ts`, `e2e/{estimates,fast-estimate,takeoff}.spec.ts`.
