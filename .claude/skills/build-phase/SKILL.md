---
name: build-phase
description: Runs one roadmap phase of the TRUST platform end to end — plan, tests, build, review, status update. Use when the user says "build phase N", "ابدأ المرحلة", or to continue the roadmap.
argument-hint: "[phase-number]"
arguments: [phase]
disable-model-invocation: true
---

Build phase $phase of `docs/02-roadmap.md`.

1. Read `docs/STATUS.md`. If an earlier phase is not green, stop and say what is missing.
2. Delegate planning to the `spec-planner` agent for phase $phase. Show the plan; if it lists open questions, ask the user before coding.
3. Create a task list from the plan (TaskCreate) so progress is visible.
4. Schema first: apply the schema delta, create the migration (`prisma-migration` skill), run the `schema-guardian` agent, fix blockers.
5. Tests first: use the `test-writer` agent for the phase's acceptance criteria. They should fail.
6. Implement module by module following `new-module` conventions. Keep services pure where possible; UI follows `rtl-ui`.
7. Run `pnpm typecheck && pnpm lint && pnpm test && pnpm test:int`. Fix until green.
8. Reviews: `ledger-money-reviewer` (if money/stock/payroll/finance touched), `authz-auditor`, `rtl-ui-reviewer`. Fix blockers.
9. E2E: add the phase demo flow as a Playwright test; run the `e2e-runner` agent.
10. Seed: extend `prisma/seed.ts` so the demo works on a fresh DB.
11. Write `docs/demos/phase-$phase.md` (demo script) and update `docs/STATUS.md` (done / next / known gaps).
12. Commit with a clear message per logical step (only if the user asked you to commit).
