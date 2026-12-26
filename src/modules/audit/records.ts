/**
 * The record behind an audit row: a name people recognise and the page that shows it, instead of an id. Looked up in
 * one query per type for the rows on screen; a type without a page (or a deleted record) has no link.
 */
import "server-only";
import { db } from "@/lib/db";
import { asDbDate, dateOnly, dmy } from "@/lib/time";
import { SETTING_GROUPS } from "@/modules/settings/groups";

export interface AuditRecord {
  label: string | null;
  href: string | null;
}

type Found = [id: string, label: string | null, href: string | null];
type Loader = (ids: string[]) => Promise<Found[]>;

const q = (s: string | null | undefined) => encodeURIComponent(s ?? "");
const byId = (ids: string[]) => ({ where: { id: { in: ids } } });
const month = (r: { periodMonth: number; periodYear: number }) =>
  `${String(r.periodMonth).padStart(2, "0")}-${r.periodYear}`;
const emp = { employee: { select: { id: true, fullName: true } } } as const;
const proj = { project: { select: { id: true, name: true } } } as const;

const LOADERS: Record<string, Loader> = {
  User: async (ids) =>
    (await db.user.findMany({ ...byId(ids), select: { id: true, username: true } })).map((u) => [
      u.id,
      u.username,
      `/settings/users?q=${q(u.username)}`,
    ]),
  Client: async (ids) =>
    (await db.client.findMany({ ...byId(ids), select: { id: true, name: true } })).map((c) => [
      c.id,
      c.name,
      `/clients/${c.id}`,
    ]),
  SiteVisit: async (ids) =>
    (await db.siteVisit.findMany({ ...byId(ids), select: { id: true, client: true } })).map((v) => [
      v.id,
      v.client.name,
      `/clients/${v.client.id}`,
    ]),
  Project: async (ids) =>
    (await db.project.findMany({ ...byId(ids), select: { id: true, name: true } })).map((p) => [
      p.id,
      p.name,
      `/projects/${p.id}`,
    ]),
  Estimate: async (ids) =>
    (await db.estimate.findMany({ ...byId(ids), select: { id: true, title: true } })).map((e) => [
      e.id,
      e.title,
      `/estimates/${e.id}`,
    ]),
  EstimateVersion: async (ids) =>
    (
      await db.estimateVersion.findMany({
        ...byId(ids),
        select: { id: true, versionNo: true, estimateId: true, estimate: { select: { title: true } } },
      })
    ).map((v) => [v.id, `${v.estimate.title} · ${v.versionNo}`, `/estimates/${v.estimateId}/v/${v.versionNo}`]),
  EstimateLine: async (ids) =>
    (
      await db.estimateLine.findMany({
        ...byId(ids),
        select: {
          id: true,
          version: { select: { versionNo: true, estimateId: true, estimate: { select: { title: true } } } },
        },
      })
    ).map((l) => [
      l.id,
      `${l.version.estimate.title} · ${l.version.versionNo}`,
      `/estimates/${l.version.estimateId}/v/${l.version.versionNo}`,
    ]),
  Quotation: async (ids) =>
    (await db.quotation.findMany({ ...byId(ids), select: { id: true, number: true } })).map((x) => [
      x.id,
      x.number,
      `/quotations/${x.id}`,
    ]),
  Invoice: async (ids) =>
    (await db.invoice.findMany({ ...byId(ids), select: { id: true, number: true, client: true } })).map((i) => [
      i.id,
      i.number ?? i.client.name,
      `/finance/invoices/${i.id}`,
    ]),
  ClientPayment: async (ids) =>
    (await db.clientPayment.findMany({ ...byId(ids), select: { id: true, client: true } })).map((p) => [
      p.id,
      p.client.name,
      "/finance/payments",
    ]),
  ContractorPayment: async (ids) =>
    (await db.contractorPayment.findMany({ ...byId(ids), include: { contractor: true } })).map((p) => [
      p.id,
      p.contractor.name,
      `/projects/${p.projectId}/contractors`,
    ]),
  ContractorAssignment: async (ids) =>
    (await db.contractorAssignment.findMany({ ...byId(ids), include: { contractor: true } })).map((a) => [
      a.id,
      a.contractor.name,
      `/projects/${a.projectId}/contractors`,
    ]),
  ChangeOrder: async (ids) =>
    (await db.changeOrder.findMany({ ...byId(ids), select: { id: true, number: true, projectId: true } })).map((c) => [
      c.id,
      c.number,
      `/projects/${c.projectId}/change-orders/${c.id}`,
    ]),
  StockMovement: async (ids) =>
    (
      await db.stockMovement.findMany({
        ...byId(ids),
        select: { id: true, material: { select: { nameAr: true } }, store: { select: { projectId: true } } },
      })
    ).map((m) => [m.id, m.material.nameAr, m.store.projectId ? `/projects/${m.store.projectId}/store` : "/inventory"]),
  VarianceRequest: async (ids) =>
    (
      await db.varianceRequest.findMany({
        ...byId(ids),
        select: {
          id: true,
          movement: {
            select: { material: { select: { nameAr: true } }, store: { select: { projectId: true } } },
          },
        },
      })
    ).map((v) => [
      v.id,
      v.movement.material.nameAr,
      v.movement.store.projectId ? `/projects/${v.movement.store.projectId}/store` : "/inventory",
    ]),
  PurchaseRequest: async (ids) =>
    (await db.purchaseRequest.findMany({ ...byId(ids), select: { id: true, ...proj } })).map((r) => [
      r.id,
      r.project.name,
      `/projects/${r.project.id}/store?tab=requests`,
    ]),
  PurchaseInvoice: async (ids) =>
    (
      await db.purchaseInvoice.findMany({
        ...byId(ids),
        select: { id: true, number: true, supplier: { select: { name: true } } },
      })
    ).map((b) => [b.id, [b.supplier.name, b.number].filter(Boolean).join(" — "), `/finance/bills/${b.id}`]),
  Task: async (ids) =>
    (await db.task.findMany({ ...byId(ids), select: { id: true, title: true, projectId: true } })).map((t) => [
      t.id,
      t.title,
      `/projects/${t.projectId}/tasks`,
    ]),
  DailyReport: async (ids) =>
    (await db.dailyReport.findMany({ ...byId(ids), select: { id: true, workDate: true, ...proj } })).map((r) => [
      r.id,
      `${r.project.name} · ${dmy(asDbDate(dateOnly(r.workDate)))}`,
      `/reports/${r.id}`,
    ]),
  Employee: async (ids) =>
    (await db.employee.findMany({ ...byId(ids), select: { id: true, fullName: true } })).map((e) => [
      e.id,
      e.fullName,
      `/hr/employees/${e.id}`,
    ]),
  SalaryHistory: async (ids) =>
    (await db.salaryHistory.findMany({ ...byId(ids), select: { id: true, ...emp } })).map(employeeRecord),
  OvertimeRequest: async (ids) =>
    (await db.overtimeRequest.findMany({ ...byId(ids), select: { id: true, ...emp } })).map(employeeRecord),
  LeaveRecord: async (ids) =>
    (await db.leaveRecord.findMany({ ...byId(ids), select: { id: true, ...emp } })).map(employeeRecord),
  ManualAttendance: async (ids) =>
    (await db.manualAttendance.findMany({ ...byId(ids), select: { id: true, ...emp } })).map(employeeRecord),
  CustodyTransaction: async (ids) =>
    (await db.custodyTransaction.findMany({ ...byId(ids), select: { id: true, account: { select: emp } } })).map(
      (x) => [x.id, x.account.employee.fullName, `/custody/${x.account.employee.id}`],
    ),
  CustodySettlement: async (ids) =>
    (await db.custodySettlement.findMany({ ...byId(ids), select: { id: true, account: { select: emp } } })).map((x) => [
      x.id,
      x.account.employee.fullName,
      `/custody/${x.account.employee.id}`,
    ]),
  PayrollRun: async (ids) =>
    (await db.payrollRun.findMany({ ...byId(ids), select: { id: true, periodMonth: true, periodYear: true } })).map(
      (r) => [r.id, month(r), `/payroll/${r.id}`],
    ),
  Payslip: async (ids) =>
    (await db.payslip.findMany({ ...byId(ids), select: { id: true, runId: true, employeeNameSnapshot: true } })).map(
      (p) => [p.id, p.employeeNameSnapshot, `/payroll/${p.runId}/payslips/${p.id}`],
    ),
  PortalLock: async (ids) =>
    (await db.portalLock.findMany({ ...byId(ids), select: { id: true, ...proj } })).map((l) => [
      l.id,
      l.project.name,
      "/finance/locks",
    ]),
  LockSuggestion: async (ids) =>
    (await db.lockSuggestion.findMany({ ...byId(ids), select: { id: true, ...proj } })).map((l) => [
      l.id,
      l.project.name,
      "/finance/locks",
    ]),
  CatalogItem: async (ids) =>
    (await db.catalogItem.findMany({ ...byId(ids), select: { id: true, nameAr: true, code: true } })).map((i) => [
      i.id,
      i.nameAr,
      `/catalog/items?q=${q(i.code ?? i.nameAr)}`,
    ]),
  Material: async (ids) =>
    (await db.material.findMany({ ...byId(ids), select: { id: true, nameAr: true, code: true } })).map((m) => [
      m.id,
      m.nameAr,
      `/catalog/materials?q=${q(m.code ?? m.nameAr)}`,
    ]),
  Supplier: async (ids) =>
    (await db.supplier.findMany({ ...byId(ids), select: { id: true, name: true } })).map((s) => [
      s.id,
      s.name,
      `/catalog/suppliers?q=${q(s.name)}`,
    ]),
  Contractor: async (ids) =>
    (await db.contractor.findMany({ ...byId(ids), select: { id: true, name: true } })).map((c) => [
      c.id,
      c.name,
      `/catalog/contractors?q=${q(c.name)}`,
    ]),
  Unit: async (ids) =>
    (await db.unit.findMany({ ...byId(ids), select: { id: true, nameAr: true } })).map((u) => [
      u.id,
      u.nameAr,
      "/catalog/units",
    ]),
  Region: async (ids) =>
    (await db.region.findMany({ ...byId(ids), select: { id: true, nameAr: true } })).map((r) => [
      r.id,
      r.nameAr,
      "/catalog/regions",
    ]),
  ItemCategory: async (ids) =>
    (await db.itemCategory.findMany({ ...byId(ids), select: { id: true, nameAr: true } })).map((c) => [
      c.id,
      c.nameAr,
      "/catalog/categories",
    ]),
  Service: async (ids) =>
    (await db.service.findMany({ ...byId(ids), select: { id: true, nameAr: true } })).map((s) => [
      s.id,
      s.nameAr,
      "/settings/services",
    ]),
  Holiday: async (ids) =>
    (await db.holiday.findMany({ ...byId(ids), select: { id: true, name: true } })).map((h) => [
      h.id,
      h.name,
      "/settings/calendar",
    ]),
  WorkSchedule: async (ids) =>
    (await db.workSchedule.findMany({ ...byId(ids), select: { id: true, name: true } })).map((w) => [
      w.id,
      w.name,
      "/settings/calendar",
    ]),
  PaymentMilestone: async (ids) => {
    const rows = await db.paymentMilestone.findMany({
      ...byId(ids),
      select: { id: true, label: true, projectId: true },
    });
    // a deleted one is named from what the deletion recorded
    const gone = await db.auditLog.findMany({
      where: {
        entityType: "PaymentMilestone",
        action: "milestone.delete",
        entityId: { in: ids.filter((x) => !rows.some((r) => r.id === x)) },
      },
      select: { entityId: true, before: true },
    });
    return [
      ...rows,
      ...gone.map((g) => ({ id: g.entityId, ...(g.before as { label: string; projectId: string }) })),
    ].map((m) => [m.id, m.label, `/projects/${m.projectId}/finance`] as Found);
  },
  ApprovalRequest: async (ids) =>
    (await db.approvalRequest.findMany({ ...byId(ids), select: { id: true, summary: true } })).map((a) => [
      a.id,
      a.summary,
      "/approvals",
    ]),
  AttendanceException: async (ids) =>
    (await db.attendanceException.findMany({ ...byId(ids), select: { id: true, ...emp } })).map((x) => [
      x.id,
      x.employee.fullName,
      "/attendance/exceptions",
    ]),
  AttendanceSession: async (ids) =>
    (await db.attendanceSession.findMany({ ...byId(ids), select: { id: true, user: true, ...proj } })).map((s) => [
      s.id,
      `${s.user.name} · ${s.project.name}`,
      "/attendance",
    ]),
  GeofenceCheck: async (ids) =>
    (await db.geofenceCheck.findMany({ ...byId(ids), select: { id: true, user: true, ...proj } })).map((c) => [
      c.id,
      `${c.user.name} · ${c.project.name}`,
      "/attendance",
    ]),
  MorningStatus: async (ids) =>
    (await db.morningStatus.findMany({ ...byId(ids), select: { id: true, workDate: true, ...proj } })).map((s) => [
      s.id,
      `${s.project.name} · ${dmy(asDbDate(dateOnly(s.workDate)))}`,
      `/projects/${s.project.id}`,
    ]),
  Device: async (ids) =>
    (
      await db.device.findMany({
        ...byId(ids),
        select: { id: true, user: { select: { name: true, employee: { select: { id: true } } } } },
      })
    ).map((d) => [d.id, d.user.name, d.user.employee ? `/hr/employees/${d.user.employee.id}` : null]),
  // the id is the file's own record; the screen is where imports are made
  FingerprintImport: async (ids) => ids.map((id) => [id, null, "/attendance/fingerprint"]),
  CatalogImport: async (ids) => ids.map((id) => [id, id.split(":")[1] ?? null, "/catalog/import"]),
  MediaAsset: async (ids) =>
    (await db.mediaAsset.findMany({ ...byId(ids), select: { id: true, ...proj } })).map((m) => [
      m.id,
      m.project?.name ?? null,
      m.project ? `/projects/${m.project.id}/photos` : null,
    ]),
  MediaPublication: async (ids) =>
    (await db.mediaPublication.findMany({ ...byId(ids), select: { id: true, ...proj } })).map((m) => [
      m.id,
      m.project.name,
      `/projects/${m.project.id}/photos`,
    ]),
  Message: async (ids) =>
    (
      await db.message.findMany({
        ...byId(ids),
        select: { id: true, conversation: { select: { ...proj } } },
      })
    ).map((m) => [
      m.id,
      m.conversation.project?.name ?? null,
      m.conversation.project ? `/projects/${m.conversation.project.id}/chat` : "/chats",
    ]),
  PayrollComment: async (ids) =>
    (
      await db.payrollComment.findMany({
        ...byId(ids),
        select: { id: true, runId: true, run: { select: { periodMonth: true, periodYear: true } } },
      })
    ).map((c) => [c.id, month(c.run), `/payroll/${c.runId}`]),
  PayrollDispute: async (ids) =>
    (
      await db.payrollDispute.findMany({
        ...byId(ids),
        select: { id: true, payslip: { select: { id: true, runId: true, employeeNameSnapshot: true } } },
      })
    ).map((d) => [d.id, d.payslip.employeeNameSnapshot, `/payroll/${d.payslip.runId}/payslips/${d.payslip.id}`]),
  PolicyVersion: async (ids) =>
    (await db.policyVersion.findMany({ ...byId(ids), select: { id: true, versionNo: true } })).map((v) => [
      v.id,
      String(v.versionNo),
      "/payroll/policy",
    ]),
  PushSubscription: async (ids) =>
    (await db.pushSubscription.findMany({ ...byId(ids), select: { id: true, user: true } })).map((s) => [
      s.id,
      s.user.name,
      null,
    ]),
  TaskTemplate: async (ids) =>
    (await db.taskTemplate.findMany({ ...byId(ids), select: { id: true, title: true, projectId: true } })).map((t) => [
      t.id,
      t.title,
      `/projects/${t.projectId}/tasks`,
    ]),
  MaterialPrice: async (ids) =>
    (await db.materialPrice.findMany({ ...byId(ids), select: { id: true, material: true } })).map((p) => [
      p.id,
      p.material.nameAr,
      `/catalog/materials?q=${q(p.material.code ?? p.material.nameAr)}`,
    ]),
  LaborRate: async (ids) =>
    (await db.laborRate.findMany({ ...byId(ids), select: { id: true, item: true } })).map((r) => [
      r.id,
      r.item.nameAr,
      `/catalog/items?q=${q(r.item.code ?? r.item.nameAr)}`,
    ]),
};

function employeeRecord(x: { id: string; employee: { id: string; fullName: string } }): Found {
  return [x.id, x.employee.fullName, `/hr/employees/${x.employee.id}`];
}

/** The entity types a row can be named and linked for. */
export const RECORD_TYPES = Object.keys(LOADERS);

/** A setting's id is its key: the label is the field's label (`settings.keys.*`, translated by the caller). */
export const settingPage = (key: string) => {
  const group = Object.entries(SETTING_GROUPS).find(([, fields]) => fields.some((f) => f.key === key))?.[0];
  return group ? `/settings/${group}` : null;
};

/** `${entityType}:${entityId}` → the record, for the rows given. */
export async function describeRecords(rows: { entityType: string; entityId: string }[]) {
  const ids = new Map<string, Set<string>>();
  for (const r of rows) ids.set(r.entityType, (ids.get(r.entityType) ?? new Set()).add(r.entityId));
  const out = new Map<string, AuditRecord>();
  await Promise.all(
    [...ids].map(async ([type, set]) => {
      if (type === "Setting") {
        for (const key of set) out.set(`${type}:${key}`, { label: null, href: settingPage(key) });
        return;
      }
      for (const [id, label, href] of (await LOADERS[type]?.([...set])) ?? [])
        out.set(`${type}:${id}`, { label, href });
    }),
  );
  return out;
}
