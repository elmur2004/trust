---
name: seed-and-fixtures
description: How to write realistic Arabic seed data and test fixtures (regions, materials with prices, catalog items with BOM, contractors, clients, an accepted estimate, an active project with stock and attendance). Use when a phase needs demo data or tests need fixtures.
---

- `prisma/seed.ts` is idempotent (upserts by natural keys) and layered: `seedCore` (users for every role, settings, units, regions الشروق/الزقازيق/القاهرة الجديدة/العاشر, work schedules, holidays) → `seedCatalog` (≈40 materials with prices per region, ≈80 items in sections: مباني، محارة، كهرباء، سباكة، أرضيات، دهانات، جبس بورد، نجارة، ألوميتال، أعمال شركات) → `seedSales` (clients in every pipeline stage, quotations) → `seedProjects` (one accepted estimate → active project with plan, movements, tasks, reports, attendance for the last 30 days incl. some exceptions) → `seedFinance` (milestones, invoices, payments, one project that triggers a lock suggestion) → `seedPayroll` (policy v1 defaults).
- Use believable Egyptian data: names (م. عمرو، م. محمود، م. شيماء، أ. أحمد), phones 010/011/012/015, real-ish coordinates in El Shorouk and Zagazig, prices in EGP of 2026 magnitude (e.g. أسمنت ≈ طن, طوب أحمر بالألف).
- Default passwords only in dev; print the login table at the end of the seed.
- Test fixtures in `src/test/fixtures/*.ts` are small builders (`buildMaterial({...})`) used by unit/integration tests; never rely on the full seed in tests.
