# reports — الديلي ريبورت

Spec: `docs/modules/07-tasks-daily-reports.md` ("Daily report", "Month report"); defaults `docs/plans/phase-6.md` (Q6–Q10).

- Writes only in `service.ts`: `submitReport` (create or edit before review; MISSING → late SUBMITTED/INCOMPLETE
  within `reports.lateSubmitDays`; links the day's tasks and photos; stores `flags` from `computeFlags`),
  `reviewReport` (reviewer ≠ author; reject needs a comment; MISSING only accepted with an excuse; ACCEPTED writes
  one ContractorWorkLog per DONE task with a contractor and quantity), `bulkAccept` (unflagged SUBMITTED only),
  `markMissing(now)` (02:00 job, 3-day catch-up, locked payroll days skipped).
- `isLate` is decided by the first sending (after its day, or over MISSING) and an edit never changes it. A reviewed
  report, accepted or rejected, takes no edit or resend.
- Lock order: advisory lock `('report', project:author:day)` → report row FOR UPDATE. Idempotent by the first
  submission's clientMutationId (edits keep it).
- Payroll reads `reportsForPayroll(userId, from, to)` (MISSING + REJECTED with ids). Check-out uses
  `hasWrittenReport` (attendance `REPORT_REQUIRED`).
- DB: created SUBMITTED/INCOMPLETE/MISSING only; transitions enforced; reviewed reports frozen; review provenance
  CHECKs; frozen inside LOCKED/PAID payroll runs; never deleted.
- Reads (`repo.ts`): `reportDraft` (field form + issued materials from the ledger, the day's purchase requests,
  `editable`), `ownMissing` (follows `reports.lateSubmitDays`), `ownRecent` (the engineer's last 14), `reviewQueue`
  (every unreviewed report however old, flagged first; filters site/engineer/day; photos count the tasks' photos;
  MISSING days inside an approved payroll are left out because nothing can change them), `reportDetail`,
  `monthReport` (`handedIn` = submitted + incomplete + accepted + rejected). Client wording only through
  `portal/dto.portal.ts` (`toPortalDay`).
- Notifications: managers hear a report arrive once (in-app); the author hears accept (in-app) and reject/missing
  (with push), each opening `/field/report?projectId=…&workDate=…`.
- "اطلب خامات" on the report opens the store's `RequestSheet` (inventory module); the free text stays.
