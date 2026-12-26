/**
 * Portal lock (docs/modules/09 "Portal lock"; defaults docs/plans/phase-7.md Q8–Q11). Rules only ever create
 * suggestions for the accountant — never an automatic lock. The accountant locks with an invoice to show the
 * client; the lock releases itself when that invoice is paid (payments.ts) or by hand with a reason.
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { D, formatEGP, invoiceOpenAmount, positionBelowTolerance } from "@/lib/money";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { postCardInTx } from "@/modules/chat/service";
import { notifyRoles } from "@/modules/notifications/service";
import { getSettings } from "@/modules/settings/service";
import { notifyPortal } from "./notify";
import { assertInvoiceable } from "./payments";
import { projectPosition } from "./position";
import { overrideRange } from "./rules";

const id = z.string().min(1).max(64);

/** A suggestion's detail as comparable text (jsonb does not keep the key order it was written in). */
const flat = (detail: unknown) =>
  JSON.stringify(Object.entries((detail ?? {}) as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Re-evaluate one project's rules (nightly 02:30 and after every payment): opens missing suggestions, resolves the
 * ones whose condition cleared. Skips a project that is already locked and rules snoozed by a dismissal.
 */
export async function evaluateProject(projectId: string, now = new Date()) {
  const s = await getSettings(db, ["finance.lock.overdueDays", "finance.lock.negativeTolerance"]);
  const today = todayCairo(now);
  const pos = await projectPosition(projectId);
  const overdueBefore = asDbDate(addDays(today, -Number(s["finance.lock.overdueDays"])));
  const overdue = await db.invoice.findMany({
    where: { projectId, status: { in: ["ISSUED", "PARTIALLY_PAID"] }, dueDate: { lt: overdueBefore } },
    select: { id: true, number: true, total: true, paidAmount: true, dueDate: true },
  });
  const wanted: { rule: "NEGATIVE_POSITION" | "OVERDUE_INVOICE"; invoiceId: string | null; detail: object }[] = [];
  if (positionBelowTolerance(pos.position, String(s["finance.lock.negativeTolerance"])))
    wanted.push({
      rule: "NEGATIVE_POSITION",
      invoiceId: null,
      detail: { position: pos.position.toFixed(2), collected: pos.collected.toFixed(2), spent: pos.spent.toFixed(2) },
    });
  for (const inv of overdue) {
    const open = invoiceOpenAmount(inv.total, inv.paidAmount);
    if (!open.gt(0)) continue;
    const days = Math.floor((asDbDate(today).getTime() - inv.dueDate!.getTime()) / 86_400_000);
    wanted.push({
      rule: "OVERDUE_INVOICE",
      invoiceId: inv.id,
      detail: { invoiceNumber: inv.number, open: open.toFixed(2), daysOverdue: days },
    });
  }
  // a cancelled project gets no new suggestions (and its open ones resolve)
  const project = await db.project.findUnique({ where: { id: projectId }, select: { status: true } });
  if (project?.status === "CANCELLED") wanted.length = 0;
  const created: string[] = [];
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('lock-eval'), hashtext(${projectId}))`;
    const locked = await tx.portalLock.findFirst({ where: { projectId, releasedAt: null }, select: { id: true } });
    const open = await tx.lockSuggestion.findMany({
      where: { projectId, status: "OPEN" },
      select: { id: true, rule: true, invoiceId: true, detail: true },
    });
    const key = (r: string, inv: string | null) => `${r}:${inv ?? ""}`;
    const want = new Set(wanted.map((w) => key(w.rule, w.invoiceId)));
    // conditions that cleared
    for (const o of open)
      if (!want.has(key(o.rule, o.invoiceId)))
        await tx.lockSuggestion.updateMany({
          where: { id: o.id, status: "OPEN" },
          data: { status: "RESOLVED", closedAt: now },
        });
    // conditions that still hold: the card shows today's amount and days, not the ones of the first evaluation
    for (const o of open) {
      const w = wanted.find((x) => key(x.rule, x.invoiceId) === key(o.rule, o.invoiceId));
      if (w && flat(o.detail) !== flat(w.detail))
        await tx.lockSuggestion.updateMany({ where: { id: o.id, status: "OPEN" }, data: { detail: w.detail } });
    }
    if (locked) return;
    for (const w of wanted) {
      if (open.some((o) => key(o.rule, o.invoiceId) === key(w.rule, w.invoiceId))) continue;
      const snoozed = await tx.lockSuggestion.findFirst({
        where: { projectId, rule: w.rule, invoiceId: w.invoiceId, status: "DISMISSED", snoozedUntil: { gt: now } },
        select: { id: true },
      });
      if (snoozed) continue;
      const sug = await tx.lockSuggestion.create({
        data: { projectId, rule: w.rule, invoiceId: w.invoiceId, detail: w.detail },
        select: { id: true },
      });
      created.push(sug.id);
    }
    if (created.length) {
      const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
      await notifyRoles(tx, ["ACCOUNTANT", "OWNER"], {
        type: "lock.suggested",
        title: "اقتراح قفل بوابة",
        body: p.name,
        url: "/finance/locks",
      });
    }
  });
  return { created: created.length, position: pos.position.toFixed(2) };
}

/** Nightly over every active or handed-over project; one failing project never stops the run. */
export async function evaluateAll(now = new Date()) {
  const projects = await db.project.findMany({
    where: { status: { in: ["ACTIVE", "ON_HOLD", "HANDED_OVER"] } },
    select: { id: true },
  });
  let created = 0;
  for (const p of projects)
    created += await evaluateProject(p.id, now)
      .then((r) => r.created)
      .catch((e: unknown) => {
        console.error(`[finance.lock-suggestions] ${p.id}:`, (e as Error).message);
        return 0;
      });
  return { projects: projects.length, created };
}

const lockInput = z.object({
  projectId: id,
  invoiceId: id,
  suggestionId: id.optional().nullable(),
  message: z.string().trim().max(500).optional().nullable(),
  /** Why, for a lock nobody suggested (kept in the audit; the client never reads it). */
  reason: z.string().trim().max(500).optional().nullable(),
  postCard: z.boolean().default(true),
});

/** One click by the accountant: the portal shows only the invoice card from now on. */
export async function lockPortal(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "portal.lock");
  const i = lockInput.parse(raw);
  if (!i.suggestionId && (i.reason?.length ?? 0) < 3)
    throw Validation("اكتب سبب القفل", [{ path: ["reason"], message: "LOCK_REASON" }]);
  return db.$transaction(async (tx) => {
    // invoice row first (same order as payments and void): a payment or void racing the lock waits or is seen
    await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${i.invoiceId} FOR UPDATE`;
    const inv = await tx.invoice.findUnique({
      where: { id: i.invoiceId },
      select: { projectId: true, status: true, number: true, total: true, paidAmount: true },
    });
    if (!inv || inv.projectId !== i.projectId || !["ISSUED", "PARTIALLY_PAID"].includes(inv.status))
      throw Validation("اختار فاتورة مفتوحة من المشروع ده", [{ path: ["invoiceId"], message: "LOCK_INVOICE" }]);
    await assertInvoiceable(tx, i.projectId);
    let rule: "NEGATIVE_POSITION" | "OVERDUE_INVOICE" | "MANUAL" = "MANUAL";
    if (i.suggestionId) {
      const sug = await tx.lockSuggestion.findUnique({
        where: { id: i.suggestionId },
        select: { projectId: true, status: true, rule: true },
      });
      if (!sug || sug.projectId !== i.projectId || sug.status !== "OPEN")
        throw Conflict("SUGGESTION_CLOSED", "الاقتراح اتقفل");
      rule = sug.rule;
      const acted = await tx.lockSuggestion.updateMany({
        where: { id: i.suggestionId, status: "OPEN" },
        data: { status: "ACTED", closedAt: new Date(), closedById: ctx.userId },
      });
      if (acted.count !== 1) throw Conflict("SUGGESTION_CLOSED", "الاقتراح اتقفل");
    }
    const lock = await tx.portalLock
      .create({
        data: {
          projectId: i.projectId,
          rule,
          suggestionId: i.suggestionId ?? null,
          invoiceId: i.invoiceId,
          message: i.message ?? null,
          lockedById: ctx.userId,
        },
        select: { id: true },
      })
      .catch((e: unknown) => {
        if ((e as { code?: string }).code === "P2002") throw Conflict("ALREADY_LOCKED", "البوابة مقفولة بالفعل");
        throw e;
      });
    if (i.postCard)
      await postCardInTx(tx, i.projectId, "CLIENT", ctx.userId, {
        type: "invoice_request",
        invoiceNumber: inv.number,
        open: invoiceOpenAmount(inv.total, inv.paidAmount).toFixed(2),
      });
    await audit(tx, {
      actorId: ctx.userId,
      action: "portal.lock",
      entityType: "PortalLock",
      entityId: lock.id,
      after: {
        projectId: i.projectId,
        invoiceId: i.invoiceId,
        rule,
        message: i.message ?? null,
        reason: i.reason ?? null,
      },
    });
    await notifyPortal(tx, ctx.userId, i.projectId, "locked");
    return { lockId: lock.id };
  });
}

/** Manual release with a reason. */
export async function unlockPortal(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "portal.lock");
  const i = z.object({ projectId: id, reason: z.string().trim().min(3).max(500) }).parse(raw);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "PortalLock" WHERE "projectId" = ${i.projectId} AND "releasedAt" IS NULL FOR UPDATE`;
    if (!rows[0]) throw Conflict("NOT_LOCKED", "البوابة مش مقفولة");
    await tx.portalLock.update({
      where: { id: rows[0].id },
      data: { releasedAt: new Date(), releasedById: ctx.userId, releaseReason: i.reason },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "portal.unlock",
      entityType: "PortalLock",
      entityId: rows[0].id,
      after: { reason: i.reason },
    });
    await notifyPortal(tx, ctx.userId, i.projectId, "unlocked");
    return { lockId: rows[0].id };
  });
}

/** The hidden "open until" (≤ finance.lock.overrideMaxDays); null clears it. Never shown to the client. */
export async function setOverride(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "portal.lock");
  const i = z.object({ projectId: id, until: z.iso.date().nullable() }).parse(raw);
  const s = await getSettings(db, ["finance.lock.overrideMaxDays"]);
  const today = todayCairo();
  const range = overrideRange(today, Number(s["finance.lock.overrideMaxDays"]));
  if (i.until && (i.until < range.min || i.until > range.max))
    throw Validation("تاريخ السماح مش في المدى المسموح", [{ path: ["until"], message: "OVERRIDE_RANGE" }]);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; overrideUntil: Date | null }[]>`
      SELECT "id", "overrideUntil" FROM "PortalLock"
      WHERE "projectId" = ${i.projectId} AND "releasedAt" IS NULL FOR UPDATE`;
    if (!rows[0]) throw Conflict("NOT_LOCKED", "البوابة مش مقفولة");
    const wasOpen = !!rows[0].overrideUntil && rows[0].overrideUntil >= new Date();
    await tx.portalLock.update({
      where: { id: rows[0].id },
      data: i.until
        ? { overrideUntil: cairoTimeToUtc(i.until, "23:59"), overrideById: ctx.userId, overrideSetAt: new Date() }
        : { overrideUntil: null, overrideById: null, overrideSetAt: null },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "portal.override",
      entityType: "PortalLock",
      entityId: rows[0].id,
      after: { until: i.until },
    });
    // the client hears only when the portal actually opens or closes; the manager hears every change
    const isOpen = !!i.until;
    await notifyPortal(tx, ctx.userId, i.projectId, isOpen ? "unlocked" : "locked", {
      client: wasOpen !== isOpen,
      staffTitle: isOpen ? "اتسجل سماح مؤقت لبوابة عميل" : "اتلغى السماح المؤقت لبوابة عميل",
    });
    return { lockId: rows[0].id };
  });
}

/** Dismiss with a reason; the same rule stays quiet for finance.lock.dismissSnoozeDays. */
export async function dismissSuggestion(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "portal.lock");
  const i = z.object({ suggestionId: id, reason: z.string().trim().min(3).max(500) }).parse(raw);
  const s = await getSettings(db, ["finance.lock.dismissSnoozeDays"]);
  return db.$transaction(async (tx) => {
    const sug = await tx.lockSuggestion.findUnique({ where: { id: i.suggestionId }, select: { status: true } });
    if (!sug) throw NotFound("الاقتراح");
    if (sug.status !== "OPEN") throw Conflict("SUGGESTION_CLOSED", "الاقتراح اتقفل");
    const done = await tx.lockSuggestion.updateMany({
      where: { id: i.suggestionId, status: "OPEN" },
      data: {
        status: "DISMISSED",
        dismissReason: i.reason,
        closedAt: new Date(),
        closedById: ctx.userId,
        snoozedUntil: new Date(Date.now() + Number(s["finance.lock.dismissSnoozeDays"]) * 86_400_000),
      },
    });
    if (done.count !== 1) throw Conflict("SUGGESTION_CLOSED", "الاقتراح اتقفل");
    await audit(tx, {
      actorId: ctx.userId,
      action: "lock.dismiss",
      entityType: "LockSuggestion",
      entityId: i.suggestionId,
      after: { reason: i.reason },
    });
    return { suggestionId: i.suggestionId };
  });
}

/** For the locked portal card: what the client owes on the lock's invoice. */
export function lockAmountText(total: string, paid: string) {
  return formatEGP(invoiceOpenAmount(D(total), D(paid)));
}
