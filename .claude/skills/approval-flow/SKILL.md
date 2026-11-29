---
name: approval-flow
description: How to add a new approval type to the generic ApprovalRequest/ApprovalStep engine and show it in the manager's inbox. Use when a feature needs someone to approve or reject (estimates, variances, change orders, photos, overtime, devices, payroll).
---

Engine: `src/modules/approvals/service.ts` with `requestApproval`, `decide`, `cancel`.

To add a subject type:
1. Add the value to `enum ApprovalSubject` (additive migration).
2. Register a handler in `src/modules/approvals/registry.ts`:
   ```ts
   registry.STOCK_VARIANCE = {
     steps: [{ role: "MANAGER" }],                // ordered steps; payroll uses ACCOUNTANT → MANAGER → OWNER
     summary: (s) => `زيادة ${s.overQty} ${s.unit} — ${s.materialName}`,
     load: (tx, subjectId) => ...,                 // data for the ApprovalCard
     onApproved: (tx, ctx, subjectId) => ...,      // side effect inside the same transaction
     onRejected: (tx, ctx, subjectId, reason) => ...,
   };
   ```
3. `requestApproval(tx, { subjectType, subjectId, summary, data, projectId })` — the partial unique index guarantees one open request per subject; catch the conflict and return the open one.
4. `decide` checks the current step's role, writes the step, advances or closes, runs the hook, writes audit, notifies the requester (and the next approver).
5. The inbox UI (`/approvals`) is generic: it renders `ApprovalCard` from `summary` + `load()` data; add a type filter label in i18n.
Rejections and "return for changes" always require a comment.
