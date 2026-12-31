# catalog — البنود والأسعار

Spec: `docs/modules/02-catalog-pricing.md`; plan and defaults: `docs/plans/phase-1.md`.

- **Pure pricing** in `pricing.ts` (`pickMaterialPrice`, `pickLaborRate`, `computeItemCost`, fingerprint). No DB. Tiers:
  material R+S → R → R+any → global+S → global → global+any; labour C+R → C → R → global. Newest `effectiveFrom`, then `createdAt`, then `id`.
- **Resolver** `resolve.ts` (`resolveItemCosts(tx|db, reqs, { regionId, at })`): 3 batched queries; internal (no authz). Estimates
  call it inside their transaction to snapshot `materialPriceId` / `laborRateId`.
- **Writes** only in `service.ts` (and `import/service.ts`): `assertCan("catalog.edit")` → transaction → `audit()`.
  Archive (`isActive=false`), never delete. `MaterialPrice` / `LaborRate` are insert-only (DB trigger → 423).
  A record keeps an archived category / unit / supplier / material it already has; only new references are refused.
- `revision` bumps on BOM, pricing mode, unit, supplier or fixed-price change (drafts detect drift via the fingerprint).
- **Stale item form**: `saveItem` needs the `revision` the form was opened with for an update, locks the row and answers
  409 `STALE` (`ITEM_STALE`) when it moved. `lock.ts` (`lockItems`, id order) is shared with the fixed-price raise and
  the import's update path. Any new writer of `fixedUnitPrice` takes it and bumps `revision`.
- **Scheduled prices**: rows stay insert-only and a new price never changes a later row. `addMaterialPrice` /
  `addLaborRate` answer `later` (dates of the same series that still hold another value); `applyPriceToLater` /
  `applyRateToLater` write the value on those dates too (the newest row of a day wins, as in `pricing.ts`; safe to
  repeat). Bulk: `previewBulkPrices` / `previewBulkLabor` count series with a later price; `includeLater` (off by
  default) raises those by the same %. Grids, material sheet and contractor rates show "من <date>: <value>"
  (`components/later-prices.tsx`).
- **Related items** (`ItemBundle`, "بند بياخد معاه"): `setItemBundles` replaces the list (qtyRatio > 0, 3 dp, no self,
  no duplicates). The estimate editor reads them and skips archived children.
- **Fixed prices** have no dated history: `previewFixedPrices` → `bulkAdjustFixedPrices` changes them at once, audited
  per item (`catalog.item.fixedPrice`), refused (409) if a price moved since the preview, idempotent per mutation id.
- **Search**: `filters.ts` (`itemWhere`, `itemSearchWhere`) is shared by lists, pickers, bulk and matrix. Every word must
  match the item's `searchKey` or its supplier's `searchKey` (matched at query time; the item key has no supplier).
- `searchKey` = `searchKeyOf(...)` from `src/lib/arabic.ts`; every create/rename must refresh it.
- **Grids** page at `GRID_PAGE_SIZE` (materials, labour matrix) with a total; "select all N" fetches every matching id.
  The materials grid shows `pickMaterialPrice` for each region with no supplier (inherited = the general price); the
  sparkline is one (region, supplier) series up to today. Inline edit adds a price from today with no supplier.
- **Import**: `import/parse.ts` (cells → strings, numbers via `fromSpreadsheetNumber`) + `import/service.ts` (dry run /
  commit in one transaction; error rows block unless `validOnly`; unchanged prices are not re-inserted). Route
  `POST /api/catalog/import`. A record may repeat once per (region, supplier) / labour region. A price in a purchase unit
  is converted with the material's conversion, else `IMPORT_NO_CONVERSION`. BOM import keeps `isOptional` and waste it
  doesn't mention.
  Pricing mode: only the app's labels (ar/en) and `MODE_WORDS`, else `IMPORT_BAD_VALUE`. Empty: a new item with a fixed
  price is FIXED, an existing one keeps its mode. A fixed price on a non-FIXED row is an error. An import clears a
  fixed price only when the mode cell says materials + labour.
- **Export** `export.ts`, `GET /api/catalog/export?kind=materials|items` (`catalog.view`): the import's columns, date left
  empty so an edited price starts today. Two items of one name (the estimate import makes one for each section that
  prices the work differently) are matched by code, else by category; of one category too: `IMPORT_SAME_NAME`.
- `contractorsFor` / `components/contractor-select.tsx`: contractors with their own rate for item + region first.
- Reads (`repo.ts`) assert `catalog.view` [O, M, A]. Catalog data never reaches portal DTOs.
- Tests: `__tests__/pricing.test.ts`, `parse.test.ts`, `catalog.int.test.ts`, `import.int.test.ts`,
  `completion.int.test.ts`, `fixes.int.test.ts`.
- Gotcha (price grid): a cell that saves on blur ignores the blur caused by closing it with a key (`closed` ref); every
  opening must reset that ref. `__tests__/hook-harness.ts` drives such screen logic without a DOM.
