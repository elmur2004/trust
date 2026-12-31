/**
 * Audit trail. Call inside the same transaction as the sensitive write (docs/01-architecture.md invariant 7),
 * so a rolled-back write never leaves an audit row and a committed one always has one.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";

/** Sensitive actions from docs/modules/01-auth-roles.md "Implementation notes"; extend per module. */
export const AUDIT_ACTIONS = [
  "auth.login",
  "auth.password.change",
  "user.create",
  "user.update",
  "user.bootstrap", // scripts/ops/bootstrap.ts: the first owner account on an empty production database
  "user.role.change",
  "user.password.reset",
  "user.sessions.revoke",
  "user.deactivate",
  "user.activate",
  // catalog (phase 1)
  "catalog.unit.save",
  "catalog.region.save",
  "catalog.supplier.save",
  "catalog.contractor.save",
  "catalog.category.save",
  "catalog.material.save",
  "catalog.item.save",
  "catalog.item.bom",
  "catalog.item.bundles",
  "catalog.item.fixedPrice",
  "catalog.item.fixedBulk",
  "catalog.archive",
  "catalog.price.add",
  "catalog.price.bulk",
  "catalog.labor.add",
  "catalog.labor.bulk",
  "catalog.import",
  // estimates (phase 2)
  "estimate.create",
  "estimate.edit",
  "estimate.price.override",
  "estimate.prices.refresh",
  "estimate.submit",
  "estimate.return",
  "estimate.send",
  "estimate.version.create",
  "estimate.decision",
  "estimate.expire",
  "estimate.takeoff",
  "estimate.import",
  "estimate.purchase.save",
  "estimate.purchase.delete",
  "estimate.purchase.payment",
  "estimate.template.save",
  "estimate.template.delete",
  // approvals
  "approval.request",
  "approval.decide",
  "approval.cancel",
  "settings.change",
  // crm + quotations + invoices (phase 3)
  "client.create",
  "client.update",
  "client.stage",
  "client.file.hide",
  "visit.schedule",
  "visit.update",
  "service.save",
  "quotation.create",
  "quotation.send",
  "quotation.decision",
  "quotation.duplicate",
  "quotation.discard",
  "quotation.expire",
  "invoice.create",
  "invoice.issue",
  "invoice.delete",
  // projects + inventory (phase 4)
  "project.create",
  "project.update",
  "project.status",
  "project.members",
  "project.plan",
  "project.cancel",
  "stock.post",
  "stock.variance.approve",
  "stock.variance.reject",
  "stock.reverse",
  "stock.transfer",
  "stock.transfer.confirm",
  "stock.transfer.reject",
  "changeOrder.create",
  "changeOrder.submit",
  "changeOrder.withdraw",
  "changeOrder.decision",
  "changeOrder.cancel",
  "purchase.request",
  "purchase.decision",
  "contractor.assign",
  "contractor.payment",
  "contractor.payment.void",
  // supplier bills
  "purchase.bill.record",
  "purchase.bill.void",
  "purchase.bill.scan",
  // attendance (phase 5)
  "attendance.checkIn",
  "attendance.checkOut",
  "attendance.ping",
  "attendance.close",
  "attendance.exception.decide",
  "attendance.morning",
  "attendance.fingerprint.import",
  "attendance.leave",
  "attendance.leave.delete",
  "attendance.manual.create",
  "attendance.manual.cancel",
  "attendance.fingerprint.link",
  "attendance.fingerprint.release",
  "device.revoke",
  "device.register",
  "device.approve",
  // tasks, reports, media (phase 6)
  "task.create",
  "task.update",
  "task.cancel",
  "task.status",
  "task.check",
  "task.move",
  "task.template",
  "report.submit",
  "report.review",
  "media.publish",
  "media.unpublish",
  "media.hide",
  "media.suggest",
  "media.unsuggest",
  // custody, client finance, portal, chat (phase 7)
  "invoice.void",
  "payment.record",
  "payment.void",
  "payment.allocate",
  "payment.receipt",
  "milestone.save",
  "milestone.delete",
  "portal.lock",
  "portal.unlock",
  "portal.override",
  "lock.dismiss",
  "custody.spend",
  "custody.review",
  "custody.advance",
  "custody.cancel",
  "custody.edit",
  "custody.return",
  "custody.correct",
  "custody.settle",
  "chat.edit",
  "chat.delete",
  "invoice.requestPayment",
  "changeOrder.clientDecision",
  // payroll (phase 8)
  "payroll.create",
  "payroll.compute",
  "payroll.review",
  "payroll.sendBack",
  "payroll.approve",
  "payroll.lock",
  "payroll.paid",
  "payroll.manualLine",
  "payroll.custodyDeduction",
  "payroll.comment",
  "payroll.dispute",
  "payroll.disputeResolve",
  "payroll.policy",
  "payroll.delete",
  "salary.void",
  "overtime.cancel",
  "employee.create",
  "employee.update",
  "salary.change",
  "overtime.request",
  "overtime.decide",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** i18n key under audit.actions.* (next-intl keys cannot contain dots). */
export const auditKey = (action: string) => action.replaceAll(".", "_");

export interface AuditEntry {
  actorId: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

/** Keys never written to the audit log, at any depth. */
/** Any key that *contains* one of these (newPassword, sessionToken, apiKey, totpSecret, backupCodes, otp…). */
const SECRET_KEYS = /(pass|token|secret|otp|api.?key|backup|credential|cookie)/i;

export function redact(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(redact);
  // Decimal, Date, Prisma.Decimal…: serialise through their own toJSON ("125000.5"), never their internals.
  if (value && typeof value === "object" && typeof (value as { toJSON?: unknown }).toJSON === "function") {
    return (value as { toJSON(): unknown }).toJSON();
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SECRET_KEYS.test(k) ? "[redacted]" : redact(v),
      ]),
    );
  }
  return value;
}

const toJson = (v: unknown) =>
  v === undefined ? undefined : (JSON.parse(JSON.stringify(redact(v))) as Prisma.InputJsonValue);

/**
 * The address the current request came from (the reverse proxy's forwarded header), so every action made from a
 * browser or a phone records it. The worker, the seed and tests without a request have none. Imported lazily:
 * scripts outside Next load this file too.
 */
async function requestIp(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  } catch {
    return null;
  }
}

export async function audit(tx: Tx, e: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: e.actorId,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      before: toJson(e.before),
      after: toJson(e.after),
      ip: e.ip !== undefined ? e.ip : await requestIp(),
    },
  });
}
