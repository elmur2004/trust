/** CRM reads (staff only: client.view [O, M, A]). */
import "server-only";
import type { ClientStage, Prisma } from "@/generated/prisma/client";
import { idsMatching } from "@/lib/arabic-search";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { toLatinDigits } from "@/lib/digits";
import { db } from "@/lib/db";
import { D, round2, sum } from "@/lib/money";
import { addDays, BUSINESS_TZ, cairoTimeToUtc, dateOnly, todayCairo, workDateOf } from "@/lib/time";
import { prepStatusIn } from "@/modules/estimates/prep";
import { displayStatus } from "@/modules/quotations/status";
import { listPayments } from "@/modules/finance/repo";
import type { ClientFilter } from "./schema";
import { PIPELINE, projectStageOf, STAGES, type Stage } from "./stage";
import { visitNotes } from "./visit-text";

const viewer = (ctx: Ctx) => assertCan(ctx, "client.view");
export const PAGE_SIZE = 40;

async function clientWhere(
  f: Pick<ClientFilter, "q" | "stage" | "ownerUserId" | "source" | "overdue">,
): Promise<Prisma.ClientWhereInput> {
  // every word must be in the name, the code or a phone, however the Arabic letters or digits are typed
  const words = f.q?.split(/\s+/).filter(Boolean).slice(0, 8) ?? [];
  const search = await Promise.all(
    words.map(async (w) => ({
      OR: [{ id: { in: await idsMatching("Client", w) } }, { phone2: { contains: toLatinDigits(w) } }],
    })),
  );
  return {
    ...(f.stage ? { stage: f.stage } : {}),
    ...(f.ownerUserId ? { ownerUserId: f.ownerUserId } : {}),
    ...(f.source ? { source: f.source } : {}),
    ...(f.overdue ? { nextActionAt: { lt: new Date() } } : {}),
    ...(search.length ? { AND: search } : {}),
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
  lostReason: true,
  projects: { select: { status: true } },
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
  lostReason: string | null;
  /** Where the client's projects put them (a LOST put by mistake goes back there). */
  projectStage: Stage | null;
  ownerName: string | null;
  regionName: string | null;
};

const visitSelect = {
  id: true,
  scheduledAt: true,
  status: true,
  isPaid: true,
  address: true,
  lat: true,
  lng: true,
  outcome: true,
  cancelReason: true,
  quotationId: true,
  engineerId: true,
  engineer: { select: { name: true } },
  media: {
    where: { kind: "PHOTO", visibility: { not: "HIDDEN" }, purgedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  },
} satisfies Prisma.SiteVisitSelect;

const toVisit = (v: Prisma.SiteVisitGetPayload<{ select: typeof visitSelect }>, notes: Map<string, string>) => ({
  id: v.id,
  scheduledAt: v.scheduledAt.toISOString(),
  status: v.status,
  isPaid: v.isPaid,
  address: v.address,
  lat: v.lat?.toFixed(7) ?? null,
  lng: v.lng?.toFixed(7) ?? null,
  notes: notes.get(v.id) || null,
  outcome: v.outcome,
  cancelReason: v.cancelReason,
  quotationId: v.quotationId,
  engineerId: v.engineerId,
  engineerName: v.engineer?.name ?? null,
  photos: v.media.map((m) => m.id),
});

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
  lostReason: c.lostReason,
  projectStage: projectStageOf(c.projects.map((p) => p.status)),
  ownerName: c.owner?.name ?? null,
  regionName: c.region?.nameAr ?? null,
});

/** Kanban: every stage column (up to 60 cards each, newest activity first) with its total count. */
export async function pipelineBoard(ctx: Ctx, f: ClientFilter) {
  viewer(ctx);
  const where = await clientWhere({ ...f, stage: undefined });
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
  const where = await clientWhere(f);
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
      portalUser: { select: { username: true, createdAt: true, banned: true } },
      activities: { orderBy: { at: "desc" }, take: 150 },
      visits: { orderBy: { scheduledAt: "desc" }, select: visitSelect },
      quotations: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          number: true,
          status: true,
          total: true,
          createdAt: true,
          sentAt: true,
          invoices: { select: { status: true } },
        },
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
      projects: {
        orderBy: { createdAt: "desc" },
        select: { id: true, code: true, name: true, status: true, startDate: true },
      },
    },
  });
  if (!c) return null;
  const money = can(ctx, "finance.view");
  const [notes, files, prep, payments] = await Promise.all([
    visitNotes(db, c.id),
    db.mediaAsset.findMany({
      // a payment receipt is finance's paper, not one of the card's files
      where: {
        clientId: c.id,
        visibility: { not: "HIDDEN" },
        purgedAt: null,
        ...(money ? {} : { kind: { not: "RECEIPT" } }),
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, fileName: true, mime: true, createdAt: true, uploadedById: true },
    }),
    prepStatusIn(db, ctx, c.id),
    money ? listPayments(ctx, { clientId: c.id }) : Promise.resolve(null),
  ]);
  const actorIds = [...c.activities.map((a) => a.actorId), ...files.map((f) => f.uploadedById)];
  const actors = new Map(
    (
      await db.user.findMany({
        where: { id: { in: actorIds.filter((x): x is string => !!x) } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  const live = c.invoices.filter((i) => i.status !== "DRAFT" && i.status !== "VOID");
  const invoiced = round2(sum(live.map((i) => i.total.toString())));
  const paid = round2(sum(live.map((i) => i.paidAmount.toString())));
  return {
    prepPaid: prep.state === "PAID",
    projectStage: projectStageOf(c.projects.map((p) => p.status)),
    portal: c.portalUser
      ? {
          username: c.portalUser.username,
          since: c.portalUser.createdAt.toISOString(),
          active: !c.portalUser.banned,
        }
      : null,
    files: files.map((f) => ({
      id: f.id,
      name: f.fileName,
      image: f.mime.startsWith("image/"),
      receipt: f.kind === "RECEIPT",
      at: f.createdAt.toISOString(),
      byName: actors.get(f.uploadedById) ?? null,
    })),
    payments,
    totals: money
      ? { invoiced: invoiced.toFixed(2), paid: paid.toFixed(2), open: round2(D(invoiced).minus(paid)).toFixed(2) }
      : null,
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
    },
    timeline: c.activities.map((a) => ({
      id: a.id,
      type: a.type,
      body: a.body,
      data: a.data as Record<string, unknown> | null,
      at: a.at.toISOString(),
      actorName: a.actorId ? (actors.get(a.actorId) ?? null) : null,
    })),
    visits: c.visits.map((v) => toVisit(v, notes)),
    quotations: c.quotations.map(({ invoices, ...q }) => ({
      ...q,
      status: displayStatus(q.status, invoices),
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
    projects: c.projects.map((p) => ({ ...p, startDate: p.startDate ? dateOnly(p.startDate) : null })),
  };
}
export type ClientProfile = NonNullable<Awaited<ReturnType<typeof getClientProfile>>>;

const withClient = { ...visitSelect, client: { select: { id: true, name: true, code: true, phone: true } } };

/**
 * The office's week (Saturday to Friday, Cairo): the visits of the week of `week` (or of the visit a link names), and
 * every visit still open whose day has passed, however old.
 */
export async function visitsWeek(ctx: Ctx, opts: { week?: string; engineerId?: string; visitId?: string }) {
  viewer(ctx);
  const today = todayCairo();
  const named = opts.visitId
    ? await db.siteVisit.findUnique({ where: { id: opts.visitId }, select: { scheduledAt: true } })
    : null;
  const day = opts.week ?? (named ? workDateOf(named.scheduledAt) : today);
  const start = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 1) % 7));
  const who = opts.engineerId ? { engineerId: opts.engineerId } : {};
  const [week, overdue] = await Promise.all([
    db.siteVisit.findMany({
      where: {
        ...who,
        scheduledAt: { gte: cairoTimeToUtc(start, "00:00"), lt: cairoTimeToUtc(addDays(start, 7), "00:00") },
      },
      orderBy: { scheduledAt: "asc" },
      select: withClient,
    }),
    db.siteVisit.findMany({
      where: { ...who, status: "SCHEDULED", scheduledAt: { lt: cairoTimeToUtc(today, "00:00") } },
      orderBy: { scheduledAt: "asc" },
      take: 200,
      select: withClient,
    }),
  ]);
  const rows = [...week, ...overdue];
  const notes = await visitNotes(db, [...new Set(rows.map((v) => v.client.id))]);
  const dto = (v: (typeof rows)[number]) => ({ ...toVisit(v, notes), client: v.client });
  const late = new Set(overdue.map((v) => v.id));
  return {
    start,
    visits: week.filter((v) => !late.has(v.id)).map(dto),
    overdue: overdue.map(dto),
  };
}
export type OfficeVisit = Awaited<ReturnType<typeof visitsWeek>>["visits"][number];

/**
 * The visits on me (engineer, designer): every open one and those of the last 30 days. Of the client only the name and
 * the mobile: nothing else of their card reaches the phone.
 */
export async function myVisits(ctx: Ctx) {
  assertCan(ctx, "visit.viewOwn", { list: true });
  const rows = await db.siteVisit.findMany({
    where: {
      engineerId: ctx.userId,
      OR: [{ status: "SCHEDULED" }, { scheduledAt: { gte: new Date(Date.now() - 30 * 86400_000) } }],
    },
    orderBy: { scheduledAt: "asc" },
    take: 300,
    select: { ...visitSelect, client: { select: { id: true, name: true, phone: true } } },
  });
  const notes = await visitNotes(db, [...new Set(rows.map((v) => v.client.id))]);
  return rows.map((v) => {
    const x = toVisit(v, notes);
    return {
      id: x.id,
      scheduledAt: x.scheduledAt,
      status: x.status,
      clientName: v.client.name,
      phone: v.client.phone,
      address: x.address,
      lat: x.lat,
      lng: x.lng,
      notes: x.notes,
      outcome: x.outcome,
      cancelReason: x.cancelReason,
      photos: x.photos,
    };
  });
}
export type MyVisit = Awaited<ReturnType<typeof myVisits>>[number];

/** How many open visits I have today (the card on "Today"). */
export async function myVisitsToday(ctx: Ctx) {
  assertCan(ctx, "visit.viewOwn", { list: true });
  const today = todayCairo();
  return db.siteVisit.count({
    where: {
      engineerId: ctx.userId,
      status: "SCHEDULED",
      scheduledAt: { gte: cairoTimeToUtc(today, "00:00"), lt: cairoTimeToUtc(addDays(today, 1), "00:00") },
    },
  });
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
