/**
 * The office lists as Excel files. Each kind reads through the same repo (or the same scope and filters) as its page,
 * so the file never holds more than the screen may show; cost columns appear only for who sees costs there.
 */
import "server-only";
import { createTranslator } from "next-intl";
import { z } from "zod";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { canOpenPath } from "@/lib/auth/routing";
import { Forbidden, NotFound } from "@/lib/errors";
import { D, invoiceOpenAmount, round2, sum } from "@/lib/money";
import { todayCairo } from "@/lib/time";
import { EXPORT_CAP, toXlsx, type Column, type Sheet } from "@/lib/xlsx";
import { auditKey } from "@/lib/audit";
import ar from "@/i18n/messages/ar.json";
import { listAudit } from "@/modules/audit/repo";
import { listClients } from "@/modules/crm/repo";
import { clientFilter } from "@/modules/crm/schema";
import { custodyAccountSheet } from "@/modules/custody/repo";
import { listEstimates } from "@/modules/estimates/repo";
import { listFilter as estimateFilter } from "@/modules/estimates/schema";
import { allPositions } from "@/modules/finance/position";
import { listInvoices } from "@/modules/finance/repo";
import { contractorPayments } from "@/modules/inventory/bills/repo";
import { DIRECTION, type BaseType, type MovementType } from "@/modules/inventory/ledger";
import { movementHistory, storeRows } from "@/modules/inventory/repo";
import { listProjects } from "@/modules/projects/repo";
import { PROJECT_STATUSES } from "@/modules/projects/status";
import { listQuotations } from "@/modules/quotations/repo";
import { listFilter as quotationFilter } from "@/modules/quotations/schema";

export const EXPORT_KINDS = [
  "invoices",
  "payments",
  "positions",
  "custody",
  "clients",
  "quotations",
  "estimates",
  "projects",
  "store-stock",
  "store-movements",
  "contractor-payments",
  "audit",
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

const tr = createTranslator({ locale: "ar", messages: ar }) as unknown as ((key: string) => string) & {
  has: (key: string) => boolean;
};
/** The Arabic label of a stored code; the code itself only if nothing names it. */
const label = (ns: string, code: string | null | undefined) =>
  code ? (tr.has(`${ns}.${code}`) ? tr(`${ns}.${code}`) : code) : "";
const h = (key: string) => tr(`export.columns.${key}`);
const col = (key: string, type?: Column["type"], extra: Partial<Column> = {}): Column => ({
  header: h(key),
  type,
  ...extra,
});

/** Reads a paginated list page by page until it is all there or the cap is passed. */
async function allPages<T>(read: (page: number) => Promise<{ rows: T[]; total: number }>): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; out.length <= EXPORT_CAP; page++) {
    const r = await read(page);
    out.push(...r.rows);
    if (r.rows.length === 0 || out.length >= r.total) break;
  }
  return out;
}

/** What a movement did to the shelf, in the base unit with its sign: 0 unless it is posted. */
function signedBaseQty(m: { type: MovementType; reversesType: MovementType | null; status: string; qtyBase: string }) {
  if (m.status !== "POSTED") return "0";
  const way = m.type === "REVERSAL" ? -DIRECTION[m.reversesType as BaseType] : DIRECTION[m.type as BaseType];
  return way < 0 ? `-${m.qtyBase}` : m.qtyBase;
}

type Built = Omit<Sheet, "name" | "rows" | "totalLabel"> & { rows: Sheet["rows"] };
type Params = Record<string, string | undefined>;

const idParam = z.string().min(1).max(64);
const projectParam = z.object({ projectId: idParam });

const BUILDERS: Record<ExportKind, (ctx: Ctx, p: Params) => Promise<Built>> = {
  invoices: async (ctx, p) => {
    const f = z
      .object({
        status: z.enum(["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "VOID"]).optional(),
        clientId: idParam.optional(),
      })
      .parse(p);
    const rows = await allPages((page) => listInvoices(ctx, { ...f, page }));
    return {
      columns: [
        col("number"),
        col("client"),
        col("status"),
        col("issueDate", "date"),
        col("dueDate", "date"),
        col("project"),
        col("total", "money", { total: true }),
        col("paid", "money", { total: true }),
        col("open", "money", { total: true }),
      ],
      rows: rows.map((i) => [
        i.number,
        i.client.name,
        label("invoices.status", i.status),
        i.issueDate,
        i.dueDate,
        i.project?.code,
        // a voided invoice is owed by nobody and a draft is not issued yet: neither is added up
        i.status === "VOID" || i.status === "DRAFT" ? "0" : i.total,
        i.paidAmount,
        i.status === "ISSUED" || i.status === "PARTIALLY_PAID"
          ? invoiceOpenAmount(i.total, i.paidAmount).toFixed(2)
          : "0",
      ]),
    };
  },

  payments: async (ctx) => {
    assertCan(ctx, "finance.view");
    const rows = await db.clientPayment.findMany({
      orderBy: { receivedAt: "desc" },
      take: EXPORT_CAP + 1,
      select: {
        amount: true,
        method: true,
        reference: true,
        receivedAt: true,
        voidedAt: true,
        voidReason: true,
        client: { select: { name: true } },
        allocations: { select: { amount: true, invoice: { select: { number: true } } } },
      },
    });
    return {
      columns: [
        col("date", "date"),
        col("client"),
        col("method"),
        col("reference"),
        col("invoices"),
        col("amount", "money", { total: true }),
        col("allocated", "money", { total: true }),
        col("credit", "money", { total: true }),
        col("voided"),
      ],
      rows: rows.map((x) => {
        const allocated = x.voidedAt ? D("0") : round2(sum(x.allocations.map((a) => a.amount.toString())));
        return [
          x.receivedAt.toISOString().slice(0, 10),
          x.client.name,
          label("payments.methods", x.method),
          x.reference,
          [...new Set(x.allocations.map((a) => a.invoice.number).filter(Boolean))].join("، "),
          x.voidedAt ? "0" : x.amount.toFixed(2),
          allocated.toFixed(2),
          x.voidedAt ? "0" : invoiceOpenAmount(x.amount.toString(), allocated).toFixed(2),
          x.voidedAt ? (x.voidReason ?? tr("export.yes")) : "",
        ];
      }),
    };
  },

  positions: async (ctx) => {
    assertCan(ctx, "finance.view");
    const rows = (await allPositions()).sort((a, b) => Number(a.position) - Number(b.position));
    return {
      columns: [
        col("code"),
        col("project"),
        col("status"),
        col("collected", "money", { total: true }),
        col("spent", "money", { total: true }),
        col("position", "money", { total: true }),
      ],
      rows: rows.map((r) => [r.code, r.name, label("projectStatus", r.status), r.collected, r.spent, r.position]),
    };
  },

  custody: async (ctx, p) => {
    const { employeeId } = z.object({ employeeId: idParam }).parse(p);
    const sheet = await custodyAccountSheet(ctx, employeeId); // the permission, and 404 for an unknown employee
    const rows = await db.custodyTransaction.findMany({
      where: { account: { employeeId } },
      orderBy: { occurredAt: "desc" },
      take: EXPORT_CAP + 1,
      select: {
        occurredAt: true,
        type: true,
        status: true,
        amount: true,
        category: true,
        note: true,
        rejectReason: true,
        project: { select: { name: true } },
      },
    });
    return {
      columns: [
        col("date", "datetime"),
        col("employee"),
        col("type"),
        col("status"),
        col("category"),
        col("project"),
        col("note", undefined, { width: 36 }),
        col("amount", "money"),
      ],
      rows: rows.map((t) => [
        t.occurredAt.toISOString(),
        sheet.employee.fullName,
        label("custody.types", t.type),
        label("export.requestStatus", t.status),
        t.category,
        t.project?.name,
        t.rejectReason ?? t.note,
        t.amount.toFixed(2),
      ]),
      notes: [`${h("balance")}: ${sheet.balance}`],
    };
  },

  clients: async (ctx, p) => {
    const f = clientFilter.parse({ ...p, page: undefined, view: "table" });
    const rows = await allPages((page) => listClients(ctx, { ...f, page }));
    return {
      columns: [
        col("code"),
        col("client"),
        col("phone"),
        col("stage"),
        col("source"),
        col("owner"),
        col("region"),
        col("nextAction", undefined, { width: 36 }),
        col("nextActionAt", "datetime"),
      ],
      rows: rows.map((c) => [
        c.code,
        c.name,
        c.phone,
        label("crm.stages", c.stage),
        label("crm.sources", c.source),
        c.ownerName,
        c.regionName,
        c.nextAction,
        c.nextActionAt,
      ]),
    };
  },

  quotations: async (ctx, p) => {
    const f = quotationFilter.parse({ ...p, page: undefined });
    const rows = await allPages((page) => listQuotations(ctx, { ...f, page }));
    return {
      columns: [
        col("number"),
        col("client"),
        col("status"),
        col("date", "datetime"),
        col("validUntil", "date"),
        col("total", "money", { total: true }),
      ],
      rows: rows.map((q) => [
        q.number,
        q.client.name,
        label("quotations.status", q.status),
        q.createdAt,
        q.validUntil,
        q.total,
      ]),
    };
  },

  estimates: async (ctx, p) => {
    const f = estimateFilter.parse({ ...p, page: undefined });
    const rows = await allPages((page) => listEstimates(ctx, { ...f, page }));
    return {
      columns: [
        col("number"),
        col("title", undefined, { width: 36 }),
        col("client"),
        col("region"),
        col("version", "int"),
        col("status"),
        col("sentAt", "datetime"),
        col("validUntil", "date"),
        col("total", "money", { total: true }),
      ],
      rows: rows.map((e) => [
        e.number,
        e.title,
        e.clientName,
        e.regionName,
        e.versionNo,
        label("estimates.status", e.status),
        e.sentAt,
        e.validUntil,
        e.grandTotal,
      ]),
    };
  },

  projects: async (ctx, p) => {
    const f = z.object({ q: z.string().max(100).optional(), status: z.enum(PROJECT_STATUSES).optional() }).parse(p);
    // the projects list is an office page; field roles and the client see their own sites elsewhere
    if (!canOpenPath(ctx.role, "/projects")) throw Forbidden();
    // the page's own query: same scope, same search, its first 200
    const rows = await listProjects(ctx, f);
    return {
      columns: [
        col("code"),
        col("project"),
        col("client"),
        col("region"),
        col("status"),
        col("address", undefined, { width: 36 }),
        col("startDate", "date"),
        col("plannedEndDate", "date"),
      ],
      rows: rows.map((x) => [
        x.code,
        x.name,
        x.clientName,
        x.regionName,
        label("projectStatus", x.status),
        x.address,
        x.startDate,
        x.plannedEndDate,
      ]),
      notes: rows.length >= 200 ? [tr("export.cappedProjects")] : undefined,
    };
  },

  "store-stock": async (ctx, p) => {
    const { projectId, filter } = projectParam
      .extend({ filter: z.enum(["all", "attention", "over", "notReceived", "low"]).optional() })
      .parse(p);
    const rows = await storeRows(ctx, projectId, filter ?? "all");
    const money = can(ctx, "finance.view");
    return {
      columns: [
        col("material", undefined, { width: 32 }),
        col("unit"),
        col("planned", "qty"),
        col("revised", "qty"),
        col("received", "qty"),
        col("issued", "qty"),
        col("returned", "qty"),
        col("onHand", "qty"),
        col("remaining", "qty"),
        col("variance", "qty"),
        ...(money ? [col("plannedUnitCost", "price")] : []),
      ],
      rows: rows.map((r) => [
        r.name,
        r.unit,
        r.planned,
        r.revised,
        r.received,
        r.issued,
        r.returned,
        r.onHand,
        r.remaining,
        r.variance,
        ...(money ? [r.plannedUnitCost] : []),
      ]),
    };
  },

  "store-movements": async (ctx, p) => {
    const { projectId, material } = projectParam.extend({ material: idParam.optional() }).parse(p);
    const rows = await allPages((page) => movementHistory(ctx, projectId, { materialId: material, page }));
    const money = can(ctx, "finance.view");
    return {
      columns: [
        col("date", "datetime"),
        col("type"),
        col("status"),
        col("material", undefined, { width: 32 }),
        col("qty", "qty"),
        col("unit"),
        // direction and one unit, so the column adds up to the store's balance
        col("qtyBase", "qty", { width: 22 }),
        col("baseUnit"),
        col("reversesType"),
        col("reversedMark"),
        col("party"),
        col("by"),
        col("note", undefined, { width: 36 }),
        ...(money ? [col("cost", "money")] : []),
      ],
      rows: rows.map((m) => [
        m.occurredAt,
        label("stock.types", m.type),
        label("export.movementStatus", m.status),
        m.material,
        m.qty,
        m.unit,
        signedBaseQty(m),
        m.baseUnit,
        label("stock.types", m.reversesType),
        m.reversed ? tr("export.yes") : "",
        m.party ?? m.otherSite,
        m.by,
        m.reason,
        ...(money ? [m.totalCost] : []),
      ]),
    };
  },

  // one site's payments (its contractors tab) or the whole company's (/finance/contractor-payments)
  "contractor-payments": async (ctx, p) => {
    const f = z
      .object({
        projectId: idParam.optional(),
        site: idParam.optional(),
        contractor: idParam.optional(),
        month: z.string().max(7).optional(),
      })
      .parse(p);
    const rows = await allPages((page) =>
      contractorPayments(ctx, {
        projectId: f.projectId ?? f.site,
        contractorId: f.contractor,
        month: f.month,
        page,
      }),
    );
    return {
      columns: [
        col("date", "date"),
        col("contractor"),
        col("project", undefined, { width: 32 }),
        col("method"),
        col("note", undefined, { width: 36 }),
        col("amount", "money", { total: true }),
        col("voided"),
      ],
      rows: rows.map((x) => [
        x.date,
        x.contractor.name,
        `${x.site.code} — ${x.site.name}`,
        label("payments.methods", x.method),
        x.note,
        x.voided ? "0" : x.amount,
        x.voided ? (x.voidReason ?? tr("export.yes")) : "",
      ]),
    };
  },

  audit: async (ctx, p) => {
    const f = z
      .object({
        action: z.string().max(60).optional(),
        entity: z.string().max(60).optional(),
        record: z.string().max(100).optional(),
        actor: z.string().max(64).optional(),
        from: z.iso.date().optional(),
        to: z.iso.date().optional(),
      })
      .parse(p);
    const rows = await allPages((page) =>
      listAudit(ctx, {
        action: f.action,
        entityType: f.entity,
        entityId: f.record,
        actorId: f.actor,
        from: f.from,
        to: f.to,
        page,
        take: 500,
      }),
    );
    const owner = ctx.role === "OWNER";
    return {
      columns: [
        col("date", "datetime"),
        col("by"),
        col("action", undefined, { width: 32 }),
        col("record"),
        col("recordName", undefined, { width: 32 }),
        ...(owner ? [col("ip")] : []),
      ],
      rows: rows.map((r) => [
        r.at,
        r.actorName ?? tr("audit.system"),
        label("audit.actions", auditKey(r.action)),
        label("audit.entities", r.entityType),
        r.entityType === "Setting"
          ? label("settings.keys", r.entityId.replaceAll(".", "_"))
          : (r.entityLabel ?? r.entityId),
        ...(owner ? [r.ip] : []),
      ]),
    };
  },
};

export async function buildExport(ctx: Ctx, kind: ExportKind, params: Params) {
  const build = BUILDERS[kind];
  if (!build) throw NotFound("الملف");
  const sheet = await build(ctx, params);
  const truncated = sheet.rows.length > EXPORT_CAP;
  const buf = await toXlsx({
    ...sheet,
    name: tr(`export.kinds.${kind}`),
    totalLabel: tr("export.total"),
    rows: sheet.rows.slice(0, EXPORT_CAP),
    notes: [...(truncated ? [tr("export.capped")] : []), ...(sheet.notes ?? [])],
  });
  return { buf, truncated, filename: `${kind}-${todayCairo()}.xlsx` };
}
