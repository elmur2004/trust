---
name: new-module
description: Scaffolds or extends a feature module in src/modules with the project's conventions (zod schema, scoped repo, service with transactions and audit, DTOs, thin actions, UI, tests, module CLAUDE.md). Use when creating a new module or adding a new entity to a module.
argument-hint: "[module-name]"
arguments: [module]
---

Create or extend `src/modules/$module/` following this layout and rules.

```
src/modules/$module/
  schema.ts        # zod: inputs (create/update/filter) + shared enums; reused by forms
  repo.ts          # read queries; ALWAYS take ctx and apply scope for SITE_ENGINEER/CLIENT
  service.ts       # all writes: prisma.$transaction(async tx => { ...; await audit(tx, ...) })
  dto.ts           # staff output mappers (Decimal → string)
  dto.portal.ts    # only if clients see this data — whitelist fields, never spread
  actions.ts       # "use server": parse → getCtx → assertCan → service → revalidatePath
  components/      # UI (client components only where interaction is needed)
  __tests__/       # *.test.ts (unit) and *.int.test.ts (integration)
  CLAUDE.md        # ≤ 30 lines: purpose, key rules, links to the spec
```

Rules:

- Service functions signature: `fn(ctx: Ctx, input: Parsed<...>, tx?: Tx)`; they throw typed errors from `src/lib/errors.ts` (`NotFound`, `Forbidden`, `Conflict`, `Validation`, `Locked`) — never return error strings.
- Money/qty fields: accept strings in zod (`zMoney`, `zQty` from `src/lib/money.ts`), convert to Decimal in the service.
- Use `src/lib/sequence.ts` for human numbers (EST-2026-0001).
- Add permission actions to `src/lib/auth/permissions.ts` and its table-driven test.
- Add i18n keys under `$module.*` in both `ar.json` and `en.json`.
- Add the module's pages to the launcher, `src/app/(staff)/_nav.ts`, under the right app, with their icon and actions; their names go in `nav.*`.
- Field-facing writes also get an idempotent endpoint (see `field-mutation` skill).
- Server components fetch through `repo.ts`; never import `db` in components.
