# portal — بوابة العميل

Spec: `docs/modules/09-custody-finance-portal.md` (Client portal, Portal lock); defaults `docs/plans/phase-7.md` Q8–Q13.

- **Reads** (`repo.ts`) are CLIENT only, scoped to the client's own projects, and leave as `dto.portal.ts` whitelists.
  A new DTO gets a test with `expectPortalSafe` (`src/test/portal-safety.ts`).
- **Project pages**: home (progress, current and next stage, what waits for the client, open invoices, next payment with
  its date, reports, photos), estimate (accepted one with progress, sent ones awaiting a decision, change orders),
  gallery, chat, invoices.
- **The client's own documents** (`portalDocuments`, `components/client-documents.tsx`): estimates sent and not linked
  to a project, quotations (sent, accepted, invoiced; never draft, cancelled or replaced), invoices without a project
  (or of a cancelled one) with their payments. Shown on `/portal` and under each project home; invoices also on the
  invoices page.
- **Estimates are read-only**: the office records the decision (no accept button until the owner answers, Q13).
- **Lock** (`lock.ts`): a locked project answers 423 with invoice number, amount, due date and message. The client's
  own documents are closed while ANY of their (not cancelled) projects is locked (`clientActiveLock`).
- **PDFs** (`pdf-access.ts`, used by `/api/pdf`): ownership first (404), then the lock. Estimates: `client-summary`
  only, SENT or ACCEPTED. A locked project opens only the lock's invoice. A project's accepted estimate follows that
  project's lock only; everything not tied to a project follows the client-wide rule.
- **Gotcha**: link PDFs with `components/pdf-button.tsx`, never a plain `<a>` (the route answers 202 while rendering).
- Tests: `__tests__/portal.int.test.ts`, `dto.portal.test.ts`, `e2e/finance-portal.spec.ts`.
