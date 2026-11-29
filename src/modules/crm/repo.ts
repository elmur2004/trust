/** CRM reads (staff only: client.view [O, M, A]). */
import "server-only";
import type { ClientStage, Prisma } from "@/generated/prisma/client";
import { normalizeArabic } from "@/lib/arabic";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { toLatinDigits } from "@/lib/digits";
import { db } from "@/lib/db";
import { BUSINESS_TZ, dateOnly } from "@/lib/time";
import type { ClientFilter } from "./schema";
import { PIPELINE, STAGES, type Stage } from "./stage";

const viewer = (ctx: Ctx) => assertCan(ctx, "client.view");
export const PAGE_SIZE = 40;

function clientWhere(
  f: Pick<ClientFilter, "q" | "stage" | "ownerUserId" | "source" | "overdue">,
): Prisma.ClientWhereInput {
  const words = f.q ? normalizeArabic(f.q).split(" ").filter(Boolean) : [];
  return {
    ...(f.stage ? { stage: f.stage } : {}),
    ...(f.ownerUserId ? { ownerUserId: f.ownerUserId } : {}),
    ...(f.source ? { source: f.source } : {}),
    ...(f.overdue ? { nextActionAt: { lt: new Date() } } : {}),
    ...(words.length
      ? {
          AND: words.map((w) => ({
            OR: [
              { name: { contains: w } },
              { code: { contains: w.toUpperCase() } },
              { phone: { contains: toLatinDigits(w) } },
              { phone2: { contains: toLatinDigits(w) } },
            ],
          })),
        }
      : {}),
  };
}

const cardSelect = {
  id: true,
  code: true,
  name: true,
  phone: true,
  stage: true,
  source: true,
  nextAction: true,
  nextActionAt: true,
  updatedAt: true,
  lostReasonCode: true,
  owner: { select: { id: true, name: true } },
  region: { select: { nameAr: true } },
} satisfies Prisma.ClientSelect;

export type ClientCard = {
  id: string;
  code: string;
  name: string;
  phone: string;
  stage: Stage;
  source: string | null;
  nextAction: string | null;
  nextActionAt: string | null;
  overdue: boolean;
  updatedAt: string;
  lostReasonCode: string | null;
  ownerName: string | null;
  regionName: string | null;
};

const toCard = (c: Prisma.ClientGetPayload<{ select: typeof cardSelect }>): ClientCard => ({
  id: c.id,
  code: c.code,
  name: c.name,
  phone: c.phone,
  stage: c.stage as Stage,
  source: c.source,
  nextAction: c.nextAction,
  nextActionAt: c.nextActionAt?.toISOString() ?? null,
  overdue: !!c.nextActionAt && c.nextActionAt.getTime() < Date.now(),
  updatedAt: c.updatedAt.toISOString(),
  lostReasonCode: c.lostReasonCode,
  ownerName: c.owner?.name ?? null,
  regionName: c.region?.nameAr ?? null,
});

/** Kanban: every stage column (up to 60 cards each, newest activity first) with its total count. */
export async function pipelineBoard(ctx: Ctx, f: ClientFilter) {
  viewer(ctx);
  const where = clientWhere({ ...f, stage: undefined });
  const counts = await db.client.groupBy({ by: ["stage"], where, _count: { _all: true } });
  const cols = await Promise.all(
    STAGES.map(async (stage) => ({
      stage,
      count: counts.find((c) => c.stage === stage)?._count._all ?? 0,
      cards: (
        await db.client.findMany({
          where: { ...where, stage },
          orderBy: { updatedAt: "desc" },
          take: 60,
          select: cardSelect,
        })
      ).map(toCard),
    })),
  );
  return cols;
}

export async function listClients(ctx: Ctx, f: ClientFilter) {
  viewer(ctx);
  const where = clientWhere(f);
  const [total, rows] = await Promise.all([
    db.client.count({ where }),
    db.client.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: cardSelect,
    }),
  ]);
  return { total, pageSize: PAGE_SIZE, rows: rows.map(toCard) };
}

export async function getClientProfile(ctx: Ctx, id: string) {
  viewer(ctx);
  const c = await db.client.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, name: true } },
      region: { select: { id: true, nameAr: true } },
      activities: { orderBy: { at: "desc" }, take: 150 },
      visits: { orderBy: { scheduledAt: "desc" }, include: { engineer: { select: { name: true } } } },
      quotations: {
        orderBy: { createdAt: "desc" },
        select: { id: true, number: true, status: true, total: true, createdAt: true, sentAt: true },
      },
      estimates: {
        where: { kind: "ESTIMATE" },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          number: true,
          title: true,
          versions: {
            orderBy: { versionNo: "desc" },
            take: 1,
            select: { versionNo: true, status: true, grandTotal: true },
          },
        },
      },
      invoices: {
        orderBy: { createdAt: "desc" },
        select: { id: true, number: true, status: true, total: true, paidAmount: true, dueDate: true },
      },
      projects: { select: { id: true, code: true, name: true, status: true } },
    },
  });
  if (!c) return null;
  const actors = new Map(
    (
      await db.user.findMany({
        where: { id: { in: c.activities.map((a) => a.actorId).filter((x): x is string => !!x) } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  return {
    client: {
      id: c.id,
      code: c.code,
      name: c.name,
      phone: c.phone,
      phone2: c.phone2,
      email: c.email,
      address: c.address,
      source: c.source,
      stage: c.stage as Stage,
      stageChangedAt: c.stageChangedAt.toISOString(),
      lostReasonCode: c.lostReasonCode,
      lostReason: c.lostReason,
      nextAction: c.nextAction,
      nextActionAt: c.nextActionAt?.toISOString() ?? null,
      notes: c.notes,
      updatedAt: c.updatedAt.toISOString(),
      owner: c.owner,
      region: c.region,
      hasPortal: !!c.portalUserId,
    },
    timeline: c.activities.map((a) => ({
      id: a.id,
      type: a.type,
      body: a.body,
      data: a.data as Record<string, unknown> | null,
      at: a.at.toISOString(),
      actorName: a.actorId ? (actors.get(a.actorId) ?? null) : null,
    })),
    visits: c.visits.map((v) => ({
      id: v.id,
      scheduledAt: v.scheduledAt.toISOString(),
      status: v.status,
      isPaid: v.isPaid,
      address: v.address,
      outcome: v.outcome,
      cancelReason: v.cancelReason,
      engineerName: v.engineer?.name ?? null,
      quotationId: v.quotationId,
    })),
    quotations: c.quotations.map((q) => ({
      ...q,
      total: q.total.toFixed(2),
      createdAt: q.createdAt.toISOString(),
      sentAt: q.sentAt?.toISOString() ?? null,
    })),
    estimates: c.estimates.map((e) => ({
      id: e.id,
      number: e.number,
      title: e.title,
      versionNo: e.versions[0]?.versionNo ?? 1,
      status: e.versions[0]?.status ?? "DRAFT",
      grandTotal: e.versions[0]?.grandTotal.toFixed(2) ?? "0.00",
    })),
    invoices: c.invoices.map((i) => ({
      ...i,
      total: i.total.toFixed(2),
      paidAmount: i.paidAmount.toFixed(2),
      dueDate: i.dueDate ? dateOnly(i.dueDate) : null,
    })),
    projects: c.projects,
  };
}
export type ClientProfile = NonNullable<Awaited<ReturnType<typeof getClientProfile>>>;

export async function listVisits(ctx: Ctx, opts: { pastDays: number; futureDays: number; engineerId?: string }) {
  viewer(ctx);
  const now = Date.now();
  const rows = await db.siteVisit.findMany({
    where: {
      scheduledAt: { gte: new Date(now - opts.pastDays * 86400_000), lt: new Date(now + opts.futureDays * 86400_000) },
      ...(opts.engineerId ? { engineerId: opts.engineerId } : {}),
    },
    orderBy: { scheduledAt: "asc" },
    include: {
      client: { select: { id: true, name: true, code: true, phone: true } },
      engineer: { select: { name: true } },
    },
  });
  return rows.map((v) => ({
    id: v.id,
    scheduledAt: v.scheduledAt.toISOString(),
    status: v.status,
    isPaid: v.isPaid,
    address: v.address,
    outcome: v.outcome,
    engineerName: v.engineer?.name ?? null,
    quotationId: v.quotationId,
    client: v.client,
  }));
}

/** People who can own a client or go on a visit (office + engineers). */
export async function staffOptions(ctx: Ctx) {
  viewer(ctx);
  return db.user.findMany({
    where: { banned: false, role: { in: ["OWNER", "MANAGER", "SITE_ENGINEER", "DESIGNER"] } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, role: true },
  });
}

/**
 * Pipeline per Cairo month: clients that ENTERED each stage (stage-change rows, creation = LEAD), currently in each
 * stage, and conversion to the next stage (entered next / entered this) for the month.
 */
export async function pipelineStats(ctx: Ctx, opts: { months: number }) {
  viewer(ctx);
  const rows = await db.$queryRaw<{ month: string; stage: ClientStage; entered: bigint }[]>`
    SELECT to_char(date_trunc('month', "at" AT TIME ZONE ${BUSINESS_TZ}), 'YYYY-MM') AS "month", "toStage" AS "stage",
           COUNT(DISTINCT "clientId") AS "entered"
    FROM "ClientStageChange"
    WHERE "at" >= (date_trunc('month', now() AT TIME ZONE ${BUSINESS_TZ}) - make_interval(months => ${opts.months - 1})) AT TIME ZONE ${BUSINESS_TZ}
    GROUP BY 1, 2 ORDER BY 1, 2`;
  const current = await db.client.groupBy({ by: ["stage"], _count: { _all: true } });
  const months = [...new Set(rows.map((r) => r.month))].sort();
  return {
    current: Object.fromEntries(STAGES.map((s) => [s, current.find((c) => c.stage === s)?._count._all ?? 0])) as Record<
      Stage,
      number
    >,
    months: months.map((m) => {
      const entered = Object.fromEntries(
        PIPELINE.map((s) => [s, Number(rows.find((r) => r.month === m && r.stage === s)?.entered ?? 0)]),
      ) as Record<string, number>;
      const lost = Number(rows.find((r) => r.month === m && r.stage === "LOST")?.entered ?? 0);
      return {
        month: m,
        entered,
        lost,
        conversion: Object.fromEntries(
          PIPELINE.slice(0, -1).map((s, i) => {
            const base = entered[s]!;
            const next = entered[PIPELINE[i + 1]!]!;
            return [s, base === 0 ? null : Math.round((next / base) * 1000) / 10];
          }),
        ) as Record<string, number | null>,
      };
    }),
  };
}

export async function overdueNextActions(ctx: Ctx, limit = 10) {
  viewer(ctx);
  const rows = await db.client.findMany({
    where: { nextActionAt: { lt: new Date() }, stage: { notIn: ["LOST", "HANDOVER"] } },
    orderBy: { nextActionAt: "asc" },
    take: limit,
    select: cardSelect,
  });
  return rows.map(toCard);
}
