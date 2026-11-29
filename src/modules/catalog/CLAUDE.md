# catalog — البنود والأسعار

Spec: `docs/modules/02-catalog-pricing.md`; plan and defaults: `docs/plans/phase-1.md`.

- **Pure pricing** in `pricing.ts` (`pickMaterialPrice`, `pickLaborRate`, `computeItemCost`, fingerprint). No DB. Tiers:
  material R+S → R → R+any → global+S → global → global+any; labour C+R → C → R → global. Newest `effectiveFrom`, then `createdAt`, then `id`.
- **Resolver** `resolve.ts` (`resolveItemCosts(tx|db, reqs, { regionId, at })`): 3 batched queries; internal (no authz). Estimates
  call it inside their transaction to snapshot `materialPriceId` / `laborRateId`.
- **Writes** only in `service.ts` (and `import/service.ts`): `assertCan("catalog.edit")` → transaction → `audit()`.
  Archive (`isActive=false`), never delete. `MaterialPrice` / `LaborRate` are insert-only (DB trigger → 423).
- `revision` bumps on BOM, pricing mode, unit, supplier or fixed-price change (drafts detect drift via the fingerprint).
- `searchKey` = `searchKeyOf(...)` from `src/lib/arabic.ts`; every create/rename must refresh it. Search matches every word.
- Import: `import/parse.ts` (cells → strings, numbers via `fromSpreadsheetNumber`) + `import/service.ts` (dry run / commit in
  one transaction; error rows block unless `validOnly`; unchanged prices are not re-inserted). Route `POST /api/catalog/import`.
- Reads (`repo.ts`) assert `catalog.view` [O, M, A]. Catalog data never reaches portal DTOs.
- Tests: `__tests__/pricing.test.ts` (calculator), `parse.test.ts`, `catalog.int.test.ts`, `import.int.test.ts`.
