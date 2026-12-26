/**
 * The permission table from docs/modules/01-auth-roles.md (plus the 2026-11-28 decisions), written
 * independently of MATRIX so the table-driven test catches accidental edits to either.
 * Letters: O OWNER · M MANAGER · A ACCOUNTANT · E SITE_ENGINEER · K STOREKEEPER · D DESIGNER · C CLIENT.
 */
import type { Action, Role } from "./permissions";

export const LETTER: Record<string, Role> = {
  O: "OWNER",
  M: "MANAGER",
  A: "ACCOUNTANT",
  E: "SITE_ENGINEER",
  K: "STOREKEEPER",
  D: "DESIGNER",
  C: "CLIENT",
};

export const EXPECTED: Record<Action, string> = {
  "dashboard.view": "O M A",
  "dashboard.owner": "O", // docs/modules/11: owner board (cash position, risk, 12 months)
  "dashboard.manager": "O M", // inbox + today's sites
  "dashboard.accounts": "O A", // due / overdue / locks / custody / payroll
  "approvals.view": "O M A",
  "audit.view": "O M", // Audit log | ✓ | ✓
  "portal.view": "C",
  "catalog.view": "O M A",
  "catalog.edit": "O M", // Catalog & prices edit | ✓ | ✓
  "estimate.view": "O M A", // Estimate create/edit | ✓ | ✓ | view
  "estimate.edit": "O M",
  "estimate.approve": "O M", // Estimate send/approve | ✓ | ✓
  "estimate.send": "O M",
  "estimate.viewInternalCosts": "O M",
  "estimate.recordClientDecision": "O M", // phase 2 decision: staff record the client's decision
  "estimate.viewOwn": "C", // CLIENT accept/reject own
  "estimate.clientDecide": "C",
  "quotation.manage": "O M A", // Quotations | ✓ | ✓ | ✓ | … | view own
  "quotation.viewOwn": "C",
  "client.view": "O M A", // Clients/pipeline | ✓ | ✓ | view
  "client.manage": "O M",
  "visit.viewOwn": "E D", // completion: visits assigned to me, on the phone
  "service.manage": "O M", // phase 3: services price list
  "project.view": "O M A E K C",
  "project.manage": "O M", // Project create/assign
  "inventory.view": "O M K",
  "stock.view": "O M A E K", // Stock movements | ✓ | ✓ | view | own sites | ✓
  "stock.move": "O M E K",
  "stock.adjust": "O M",
  "stock.approveVariance": "O M", // Approve over-plan
  "stock.transfer": "O M K", // phase 4 Q9: transfers staff-only
  "project.members": "O M", // phase 4: site team
  "changeOrder.manage": "O M", // phase 4 Q6
  "changeOrder.clientDecide": "C", // phase 7 Q13
  "purchase.request": "O M E K", // phase 4 Q7
  "purchase.approve": "O M",
  "contractor.assign": "O M",
  "contractor.pay": "O A",
  "attendance.view": "O M A",
  "attendance.checkIn": "E K", // Check-in/out | – | – | – | ✓ | ✓
  "attendance.reviewExceptions": "O M A", // 06-attendance: HR (accountant/manager) resolves
  "attendance.importFingerprint": "O M A",
  "attendance.morningPost": "E K", // phase 5: morning status
  "attendance.manage": "O M A", // phase 5: manual close, leave, devices
  "employee.view": "O M A",
  "task.assign": "O M",
  "task.view": "O M A E K", // phase 6
  "task.complete": "E K",
  "task.selfAdd": "E K", // phase 6 Q3
  "report.submit": "E",
  "report.view": "O M A E", // phase 6
  "report.review": "O M", // Review daily reports
  "media.publishToClient": "O M", // Approve photos for client
  "media.viewApproved": "C",
  "media.upload": "O M A E K", // phase 5: field photos
  "media.download": "O M C", // phase 6
  "media.clientUpload": "C", // completion: the client attaches a photo or document in their chat
  "finance.view": "O M A", // Payments, invoices, lock | ✓ | view | ✓
  "finance.manage": "O A",
  "invoice.viewOwn": "C", // view own invoices
  "portal.lock": "O A",
  "custody.view": "O M A", // Custody settle | ✓ | view | ✓ | own spends
  "custody.spend": "E",
  "custody.settle": "O A",
  "payroll.prepare": "O A", // Payroll prepare | ✓ | – | ✓
  "payroll.reviewManager": "O M", // Payroll approve | final | review
  "payroll.approveOwner": "O",
  "payroll.viewOwnPayslip": "O M A E K D", // everybody with an employee file sees their own payslip
  "payroll.view": "O M A", // phase 8: runs under review
  "payroll.policy": "O", // phase 8 Q1
  "payroll.dispute": "M A E K D", // own payslip only
  "employee.manage": "O A",
  "overtime.request": "O M A",
  "overtime.approve": "O M",
  "settings.manage": "O M", // Settings & policy | ✓ | ✓ (except money) | money settings
  "settings.money": "O A",
  "user.manageStaff": "O M", // Accounts are created by OWNER/MANAGER (staff)
  "user.manageClientAccounts": "O M A", // … or ACCOUNTANT/MANAGER (clients); OWNER too (decision)
  "user.resetPassword": "O M A", // target role limits in canManageAccount
  "user.revokeSessions": "O M",
  "chat.internal": "O M A E K",
  "chat.client": "O M A E C",
  "chat.moderate": "O M", // phase 7
};

export function expectedRoles(action: Action): Role[] {
  return EXPECTED[action].split(/\s+/).map((l) => LETTER[l]!);
}
