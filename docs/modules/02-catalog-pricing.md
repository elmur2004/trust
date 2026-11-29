# M1 — Catalog and pricing (البنود والأسعار)

## Goal
The office enters every standard item, material, labour rate and supplier product **once**, then builds estimates by picking.

## Entities (see `prisma/schema.prisma`)
`Unit`, `Material`, `MaterialPrice` (history), `Supplier`, `ItemCategory` (tree: section → subsection), `CatalogItem`, `ItemComponent` (BOM), `Region`, `Contractor`, `LaborRate` (history).

## Rules
1. **CatalogItem** has: name AR/EN, optional code (unique if set), category, unit (م², م.ط, عدد, م³, مقطوعية…), optional supplier, `pricingMode`:
   - `BOM_PLUS_LABOR` (default): price = Σ components + labour.
   - `FIXED`: a single unit price (for lump-sum items or supplier products sold as one price).
2. **ItemComponent**: material, quantity per 1 item unit, waste % (default from material). Example seed: "مباني طوب أحمر ٢٥سم" per م² → طوب 55 عدد, أسمنت 0.03 طن, رمل 0.06 م³, مياه 0.02 م³.
3. **Prices are histories, not fields.** `MaterialPrice(materialId, regionId?, supplierId?, unitPrice, effectiveFrom)`. Current price = latest effective ≤ today, region-specific first, then global.
4. **Labour**: `LaborRate(itemId, regionId, contractorId?, unitRate, effectiveFrom)`. Resolution order for a line: contractor+region → region default → global default. If none found, the line is flagged "no labour price" (red) and cannot be sent.
5. A **Contractor** has trade(s), phone, regions served, rating, notes. Contractors are priced resources, like the meeting said ("هعتبر أحمد خامة").
6. Supplier items are normal items with `supplierId`. Catalog and estimate builder can filter by supplier.
7. **Bulk price update**: upload CSV/XLSX or edit inline in a grid; select many materials → "+7%" with an effective date. Every change writes history + audit.
8. Archive, never delete, anything referenced by an estimate.

## Screens
- **Catalog** (DataTable): items with category tree on the side, search, filters (category, supplier, pricing mode, missing price), computed current unit cost column, quick edit drawer with BOM editor (add material by combobox, qty, waste).
- **Materials**: grid with current price per region, sparkline of price history, bulk update.
- **Labour rates**: matrix view item × region; contractor overrides in a drawer.
- **Contractors**, **Suppliers**, **Regions**, **Units**: simple CRUD.
- **Import**: XLSX import wizard with column mapping and dry-run preview (the office will migrate its Excel price lists).

## Acceptance
- Changing a material price updates the computed cost of every catalog item using it (draft estimates show "prices changed — refresh?"), but sent estimates do not change.
- Item cost calculator has unit tests for: waste %, region fallback, contractor override, missing price flag, FIXED mode.
- Import of 500 items finishes under 10 s and reports row-level errors.
