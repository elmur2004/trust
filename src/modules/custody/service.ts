/**
 * Custody (العهد) — docs/modules/09 "Custody"; defaults docs/plans/phase-7.md Q1–Q4. An append-only ledger per
 * employee (DB triggers): the engineer records SPENDs (PENDING, offline-friendly); the accountant records ADVANCEs
 * and RETURNs (APPROVED), approves/rejects spends in bulk, corrects with reversal rows, and settles a period.
 * `CustodyAccount.balance` is maintained here in the same transaction:
 *   balance = Σ APPROVED sign(type) × amount × (correction ? −1 : 1), sign ADVANCE +1, SPEND −1, RETURN −1.
 * An approved SPEND posts ProjectCostEntry(CUSTODY); its correction posts the negating entry.
 * Lock order: CustodyAccount rows sorted → transaction rows sorted → cost entries.
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { D, formatEGP, round2, signedMoney, zMoneyPositive } from "@/lib/money";
import { notifyUsers } from "@/modules/notifications/service";
import { isEnded } from "@/modules/projects/status";
import { getSettings } from "@/modules/settings/service";
import { joinNote } from "./note";
import { spendSeen } from "./seen";

const id = z.string().min(1).max(64);
const sign = { ADVANCE: 1, SPEND: -1, RETURN: -1, SETTLE: 0 } as const;

/** The employee's account, created on first use. */
async function accountOf(tx: Tx, employeeId: string) {
  return tx.custodyAccount.upsert({ where: { employeeId }, update: {}, create: { employeeId }, select: { id: true } });
}

/** The accountant never moves, corrects or settles their own custody (authz: no self-dealing). */
async function assertNotOwnAccount(tx: Tx, ctx: Ctx, by: { employeeId?: string; accountId?: string }) {
  const emp = by.employeeId
    ? await tx.employee.findUnique({ where: { id: by.employeeId }, select: { userId: true } })
    : await tx.custodyAccount
        .findUnique({ where: { id: by.accountId! }, select: { employee: { select: { userId: true } } } })
        .then((a) => a?.employee ?? null);
  if (!emp) throw NotFound("الموظف");
  if (emp.userId && emp.userId === ctx.userId) throw Forbidden();
}

async function lockAccounts(tx: Tx, accountIds: string[]) {
  for (const a of [...new Set(accountIds)].sort())
    await tx.$queryRaw`SELECT "id" FROM "CustodyAccount" WHERE "id" = ${a} FOR UPDATE`;
}

async function moveBalance(tx: Tx, accountId: string, delta: ReturnType<typeof round2>) {
  const a = await tx.custodyAccount.findUniqueOrThrow({ where: { id: accountId }, select: { balance: true } });
  await tx.custodyAccount.update({
    where: { id: accountId },
    data: { balance: round2(D(a.balance.toString()).plus(delta)) },
  });
}

// ───────── engineer ─────────

const spendInput = z.object({
  projectId: id,
  amount: zMoneyPositive,
  category: z.string().trim().min(1).max(60),
  note: z.string().trim().max(500).optional().nullable(),
  invoiceAssetId: id.optional().nullable(),
  /** The receipt photo queued earlier in the outbox, by its clientMutationId. */
  photoMutationId: z.string().uuid().optional().nullable(),
  noReceiptReason: z.string().trim().max(300).optional().nullable(),
  occurredAt: z.iso.datetime({ offset: true }).optional().nullable(),
  clientMutationId: z.string().uuid(),
  capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
});

/** Category from the settings list, and a receipt (or why there is none) while the company asks for one. */
async function spendSettings(category: string) {
  const s = await getSettings(db, ["custody.requireReceiptPhoto", "custody.categories"]);
  if (!(s["custody.categories"] as unknown as string[]).includes(category))
    throw Validation("البند مش من القائمة", [{ path: ["category"], message: "CUSTODY_CATEGORY" }]);
  return { requireReceipt: !!s["custody.requireReceiptPhoto"] };
}

/** The media id of a receipt photo sent before the write that uses it. */
async function uploadedPhoto(photoMutationId: string) {
  const m = await db.mediaAsset.findUnique({ where: { clientMutationId: photoMutationId }, select: { id: true } });
  if (!m) throw Conflict("PHOTO_NOT_UPLOADED", "صورة الفاتورة لسه ماوصلتش؛ استنى الإرسال وحاول تاني");
  return m.id;
}

/**
 * A newly attached receipt: the engineer's own photo of that site, which proves nothing else (another spend that still
 * counts, or a stock movement). The row is locked, so two spends sent together can't both take it.
 */
async function takeReceipt(tx: Tx, ctx: Ctx, assetId: string, projectId: string, txId?: string) {
  await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${assetId} FOR UPDATE`;
  const m = await tx.mediaAsset.findUnique({
    where: { id: assetId },
    select: {
      uploadedById: true,
      projectId: true,
      kind: true,
      stockMovementId: true,
      custodyReceipts: {
        where: {
          status: { in: ["PENDING", "APPROVED"] },
          reversesTxId: null,
          reversedBy: { is: null },
          ...(txId ? { id: { not: txId } } : {}),
        },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!m || m.uploadedById !== ctx.userId || m.projectId !== projectId || !["PHOTO", "RECEIPT"].includes(m.kind))
    throw Validation("صورة الفاتورة مش صالحة", [{ path: ["invoiceAssetId"], message: "RECEIPT_INVALID" }]);
  if (m.stockMovementId || m.custodyReceipts.length)
    throw Validation("صورة الفاتورة دي مستخدمة في حركة تانية", [{ path: ["invoiceAssetId"], message: "RECEIPT_USED" }]);
}

const receiptMissing = () =>
  Validation("لازم صورة الفاتورة أو سبب إنها مش موجودة", [{ path: ["invoiceAssetId"], message: "RECEIPT_REQUIRED" }]);

/** The site takes spends: running (or handed over, for the last small jobs), locked against a close meanwhile. */
async function assertSpendableSite(tx: Tx, projectId: string) {
  // shared lock: closing the project (FOR UPDATE) waits for this spend, then sees it as pending and refuses
  const site = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status"::text AS "status" FROM "Project" WHERE "id" = ${projectId} FOR SHARE`;
  if (!site[0]) throw NotFound("المشروع");
  if (isEnded(site[0].status)) throw Conflict("PROJECT_CLOSED", "المشروع مقفول؛ مفيش مصاريف جديدة عليه");
  if (site[0].status === "PLANNED") throw Conflict("PROJECT_NOT_ACTIVE", "المشروع لسه ما بدأش");
}

/**
 * A site engineer records a spend from their custody (PENDING). Idempotent by clientMutationId. The site must be
 * running (docs/plans/phase-7.md Q4): not one that has not started, and not a closed one, whose costs are final.
 * A handed-over site still takes the last small jobs until it is closed.
 */
export async function recordSpend(ctx: Ctx, raw: unknown) {
  const i = spendInput.parse(raw);
  assertCan(ctx, "custody.spend", { projectId: i.projectId, ownerUserId: ctx.userId });
  const prev = await db.custodyTransaction.findUnique({
    where: { clientMutationId: i.clientMutationId },
    select: { id: true, createdById: true },
  });
  if (prev) {
    if (prev.createdById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
    return { txId: prev.id, replay: true };
  }
  const emp = await db.employee.findUnique({ where: { userId: ctx.userId }, select: { id: true } });
  if (!emp) throw Validation("مفيش ملف موظف مربوط بحسابك", [{ message: "NO_EMPLOYEE" }]);
  const { requireReceipt } = await spendSettings(i.category);
  const assetId = i.invoiceAssetId ?? (i.photoMutationId ? await uploadedPhoto(i.photoMutationId) : null);
  if (!assetId && requireReceipt && !i.noReceiptReason) throw receiptMissing();
  return db
    .$transaction(async (tx) => {
      await assertSpendableSite(tx, i.projectId);
      if (assetId) await takeReceipt(tx, ctx, assetId, i.projectId);
      const acc = await accountOf(tx, emp.id);
      const t = await tx.custodyTransaction.create({
        data: {
          accountId: acc.id,
          type: "SPEND",
          status: "PENDING",
          amount: i.amount,
          category: i.category,
          projectId: i.projectId,
          note: joinNote(i.note, i.noReceiptReason),
          invoiceAssetId: assetId,
          occurredAt: i.occurredAt ? new Date(i.occurredAt) : new Date(),
          clientMutationId: i.clientMutationId,
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      await audit(tx, {
        actorId: ctx.userId,
        action: "custody.spend",
        entityType: "CustodyTransaction",
        entityId: t.id,
        after: { amount: i.amount, projectId: i.projectId },
      });
      return { txId: t.id, replay: false };
    })
    .catch(async (e: unknown) => {
      if ((e as { code?: string }).code === "P2002") {
        const again = await db.custodyTransaction.findUnique({
          where: { clientMutationId: i.clientMutationId },
          select: { id: true, createdById: true },
        });
        if (again && again.createdById === ctx.userId) return { txId: again.id, replay: true };
      }
      throw e;
    });
}

const editInput = spendInput.omit({ invoiceAssetId: true, occurredAt: true }).extend({
  txId: id,
  /** Keep the receipt the spend already has (when no new photo is sent). */ keepPhoto: z.boolean().default(false),
});

/**
 * The engineer corrects their own PENDING spend instead of cancelling it and typing it again: the same checks as
 * recording it. Idempotent by clientMutationId (kept in the audit row), also when the queued copy of an edit that
 * already arrived comes again after the review.
 */
export async function editSpend(ctx: Ctx, raw: unknown) {
  const i = editInput.parse(raw);
  // own spends only (checked on the row below); membership is asked for when the spend moves to another site
  assertCan(ctx, "custody.spend", { list: true, ownerUserId: ctx.userId });
  const applied = (tx: Tx | typeof db) =>
    tx.auditLog.count({
      where: {
        entityType: "CustodyTransaction",
        entityId: i.txId,
        action: "custody.edit",
        actorId: ctx.userId,
        after: { path: ["clientMutationId"], equals: i.clientMutationId },
      },
    });
  if (await applied(db)) return { txId: i.txId, replay: true };
  const { requireReceipt } = await spendSettings(i.category);
  const newAssetId = i.photoMutationId ? await uploadedPhoto(i.photoMutationId) : null;
  return db.$transaction(async (tx) => {
    // the project first, then the row (a close locks the project)
    await assertSpendableSite(tx, i.projectId);
    await tx.$queryRaw`SELECT "id" FROM "CustodyTransaction" WHERE "id" = ${i.txId} FOR UPDATE`;
    const t = await tx.custodyTransaction.findUnique({
      where: { id: i.txId },
      select: {
        type: true,
        status: true,
        createdById: true,
        amount: true,
        category: true,
        projectId: true,
        note: true,
        invoiceAssetId: true,
      },
    });
    if (!t || t.createdById !== ctx.userId || t.type !== "SPEND") throw NotFound("الحركة");
    if (await applied(tx)) return { txId: i.txId, replay: true };
    if (t.status !== "PENDING") throw Conflict("CUSTODY_DECIDED", "الحركة اتراجعت خلاص");
    if (t.projectId !== i.projectId)
      assertCan(ctx, "custody.spend", { projectId: i.projectId, ownerUserId: ctx.userId });
    if (newAssetId) await takeReceipt(tx, ctx, newAssetId, i.projectId, i.txId);
    const invoiceAssetId = newAssetId ?? (i.keepPhoto ? t.invoiceAssetId : null);
    if (!invoiceAssetId && requireReceipt && !i.noReceiptReason) throw receiptMissing();
    const data = {
      amount: round2(i.amount),
      category: i.category,
      projectId: i.projectId,
      note: joinNote(i.note, invoiceAssetId ? null : i.noReceiptReason),
      invoiceAssetId,
    };
    await tx.custodyTransaction.update({ where: { id: i.txId }, data });
    await audit(tx, {
      actorId: ctx.userId,
      action: "custody.edit",
      entityType: "CustodyTransaction",
      entityId: i.txId,
      before: { ...t, amount: t.amount.toFixed(2) },
      after: { ...data, amount: data.amount.toFixed(2), clientMutationId: i.clientMutationId },
    });
    return { txId: i.txId, replay: false };
  });
}

/** The engineer cancels their own PENDING spend. */
export async function cancelSpend(ctx: Ctx, raw: unknown) {
  const { txId } = z.object({ txId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; createdById: string }[]>`
      SELECT "status"::text AS "status", "createdById" FROM "CustodyTransaction" WHERE "id" = ${txId} FOR UPDATE`;
    const t = rows[0];
    if (!t || t.createdById !== ctx.userId) throw NotFound("الحركة");
    // withdrawing one's own spend stays possible after leaving its site
    assertCan(ctx, "custody.spend", { list: true, ownerUserId: ctx.userId });
    if (t.status !== "PENDING") throw Conflict("CUSTODY_DECIDED", "الحركة اتراجعت خلاص");
    await tx.custodyTransaction.update({
      where: { id: txId },
      data: { status: "CANCELLED", reviewedById: ctx.userId, reviewedAt: new Date() },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "custody.cancel",
      entityType: "CustodyTransaction",
      entityId: txId,
      after: { status: "CANCELLED" },
    });
    return { txId };
  });
}

// ───────── accountant ─────────

const reviewInput = z
  .object({
    txIds: z.array(id).min(1).max(1000),
    /** The copy of each spend the reviewer was looking at (`seen` of the sheet); the screen always sends it. */
    seen: z.record(z.string(), z.string().max(40)).optional(),
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().trim().max(500).optional().nullable(),
  })
  .superRefine((v, c) => {
    if (v.decision === "REJECT" && !v.reason)
      c.addIssue({ code: "custom", path: ["reason"], message: "REJECT_REASON" });
  });

/**
 * Approve or reject pending spends in bulk (one transaction); approvals post the project cost. A spend its engineer
 * edited after the reviewer opened the page is left pending and returned in `changed`.
 */
export async function reviewSpends(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "custody.settle");
  const i = reviewInput.parse(raw);
  const touched = new Set<string>();
  const r = await db.$transaction(async (tx) => {
    const heads = await tx.custodyTransaction.findMany({
      where: { id: { in: i.txIds } },
      select: { id: true, accountId: true },
    });
    if (heads.length !== new Set(i.txIds).size) throw NotFound("الحركة");
    await lockAccounts(
      tx,
      heads.map((h) => h.accountId),
    );
    const ids = [...new Set(i.txIds)].sort();
    await tx.$queryRaw`SELECT "id" FROM "CustodyTransaction" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
    const rows = await tx.custodyTransaction.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        accountId: true,
        type: true,
        status: true,
        amount: true,
        projectId: true,
        occurredAt: true,
        createdById: true,
        category: true,
        note: true,
        invoiceAssetId: true,
      },
    });
    const rejected: typeof rows = [];
    const changed: string[] = [];
    let done = 0;
    for (const t of rows) {
      if (t.status !== "PENDING" || t.type !== "SPEND") continue; // decided meanwhile: skipped
      if (t.createdById === ctx.userId) throw Forbidden(); // nobody approves their own spend
      if (i.seen && i.seen[t.id] !== spendSeen(t)) {
        changed.push(t.id);
        continue;
      }
      if (i.decision === "APPROVE") {
        await tx.custodyTransaction.update({
          where: { id: t.id },
          data: { status: "APPROVED", reviewedById: ctx.userId, reviewedAt: new Date() },
        });
        await moveBalance(tx, t.accountId, signedMoney(t.amount, -1));
        await tx.projectCostEntry.create({
          data: {
            projectId: t.projectId!,
            source: "CUSTODY",
            sourceId: t.id,
            amount: round2(t.amount),
            occurredAt: t.occurredAt,
            note: "مصروف عهدة",
          },
        });
        touched.add(t.projectId!);
      } else {
        await tx.custodyTransaction.update({
          where: { id: t.id },
          data: { status: "REJECTED", reviewedById: ctx.userId, reviewedAt: new Date(), rejectReason: i.reason! },
        });
        rejected.push(t);
      }
      done += 1;
    }
    // whoever recorded it is told why
    for (const t of rejected)
      await notifyUsers(tx, [t.createdById], {
        type: "custody.rejected",
        title: "مصروف عهدة اترفض",
        body: `${formatEGP(t.amount)} — ${i.reason}`,
        url: "/custody",
      });
    await audit(tx, {
      actorId: ctx.userId,
      action: "custody.review",
      entityType: "CustodyTransaction",
      entityId: ids[0]!,
      after: { ids, decision: i.decision, done, changed },
    });
    return { reviewed: done, skipped: rows.length - done - changed.length, changed };
  });
  // a new cost may turn a project's position negative: re-run its lock rules (suggestions only), never inside the tx
  if (touched.size) {
    const { evaluateProject } = await import("@/modules/finance/lock");
    for (const p of [...touched].sort()) await evaluateProject(p).catch(() => undefined);
  }
  return r;
}

const cashInput = z.object({
  employeeId: id,
  amount: zMoneyPositive,
  note: z.string().trim().max(500).optional().nullable(),
  /** Double-click / retry safety: the same id returns the first row. */
  clientMutationId: z.string().uuid().optional().nullable(),
});

async function cashMove(ctx: Ctx, raw: unknown, type: "ADVANCE" | "RETURN") {
  assertCan(ctx, "custody.settle");
  const i = cashInput.parse(raw);
  const replay = async () => {
    if (!i.clientMutationId) return null;
    const prev = await db.custodyTransaction.findUnique({
      where: { clientMutationId: i.clientMutationId },
      select: { id: true, type: true, createdById: true },
    });
    if (!prev) return null;
    if (prev.type !== type || prev.createdById !== ctx.userId)
      throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
    return { txId: prev.id, replay: true };
  };
  const prev = await replay();
  if (prev) return prev;
  return db
    .$transaction(async (tx) => {
      const emp = await tx.employee.findUnique({ where: { id: i.employeeId }, select: { id: true, userId: true } });
      if (!emp) throw NotFound("الموظف");
      await assertNotOwnAccount(tx, ctx, { employeeId: emp.id });
      const acc = await accountOf(tx, emp.id);
      await lockAccounts(tx, [acc.id]);
      const t = await tx.custodyTransaction.create({
        data: {
          accountId: acc.id,
          type,
          status: "APPROVED",
          amount: i.amount,
          note: i.note ?? null,
          occurredAt: new Date(),
          reviewedById: ctx.userId,
          reviewedAt: new Date(),
          createdById: ctx.userId,
          clientMutationId: i.clientMutationId ?? null,
        },
        select: { id: true },
      });
      await moveBalance(tx, acc.id, signedMoney(i.amount, sign[type] as 1 | -1));
      if (type === "ADVANCE" && emp.userId)
        await notifyUsers(tx, [emp.userId], {
          type: "custody.advance",
          title: "اتصرف لك عهدة",
          body: formatEGP(i.amount),
          url: "/custody",
        });
      await audit(tx, {
        actorId: ctx.userId,
        action: type === "ADVANCE" ? "custody.advance" : "custody.return",
        entityType: "CustodyTransaction",
        entityId: t.id,
        after: { employeeId: i.employeeId, amount: i.amount },
      });
      return { txId: t.id, replay: false };
    })
    .catch(async (e: unknown) => {
      if ((e as { code?: string }).code === "P2002") {
        const again = await replay();
        if (again) return again;
      }
      throw e;
    });
}

/** The accountant hands custody cash to an employee. */
export const recordAdvance = (ctx: Ctx, raw: unknown) => cashMove(ctx, raw, "ADVANCE");
/** Cash handed back by the employee. */
export const recordReturn = (ctx: Ctx, raw: unknown) => cashMove(ctx, raw, "RETURN");

/** Correct an APPROVED row with its reversal (same account, type, amount); a spend's cost is negated too. */
export async function correctTx(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "custody.settle");
  const i = z.object({ txId: id, note: z.string().trim().min(3).max(500) }).parse(raw);
  return db.$transaction(async (tx) => {
    const head = await tx.custodyTransaction.findUnique({ where: { id: i.txId }, select: { accountId: true } });
    if (!head) throw NotFound("الحركة");
    await assertNotOwnAccount(tx, ctx, { accountId: head.accountId });
    await lockAccounts(tx, [head.accountId]);
    const t = await tx.custodyTransaction.findUniqueOrThrow({
      where: { id: i.txId },
      select: {
        id: true,
        accountId: true,
        type: true,
        status: true,
        amount: true,
        projectId: true,
        reversesTxId: true,
        settlementId: true,
        reversedBy: { select: { id: true } },
      },
    });
    if (t.status !== "APPROVED" || t.reversesTxId || t.reversedBy)
      throw Conflict("CUSTODY_NOT_CORRECTABLE", "الحركة دي مينفعش تتصحح");
    if (t.settlementId)
      throw Conflict(
        "CUSTODY_SETTLED",
        "الحركة دي دخلت تسوية قفلت؛ سجّل حركة جديدة عكسها (رد عهدة أو صرف عهدة) بدل التصحيح",
      );
    const c = await tx.custodyTransaction.create({
      data: {
        accountId: t.accountId,
        type: t.type,
        status: "APPROVED",
        amount: t.amount,
        projectId: t.projectId,
        note: i.note,
        reversesTxId: t.id,
        occurredAt: new Date(),
        reviewedById: ctx.userId,
        reviewedAt: new Date(),
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await moveBalance(tx, t.accountId, signedMoney(t.amount, (sign[t.type] * -1) as 1 | -1));
    if (t.type === "SPEND") {
      const orig = await tx.projectCostEntry.findFirst({
        where: { source: "CUSTODY", sourceId: t.id, reversesEntryId: null },
        select: { id: true, projectId: true, amount: true },
      });
      if (!orig) throw Conflict("CUSTODY_COST_MISSING", "تكلفة المصروف ده مش متسجلة على المشروع");
      await tx.projectCostEntry.create({
        data: {
          projectId: orig.projectId,
          source: "CUSTODY",
          sourceId: t.id,
          amount: signedMoney(orig.amount, -1),
          occurredAt: new Date(),
          reversesEntryId: orig.id,
          note: "تصحيح مصروف عهدة",
        },
      });
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "custody.correct",
      entityType: "CustodyTransaction",
      entityId: c.id,
      after: { reverses: t.id, note: i.note },
    });
    return { txId: c.id };
  });
}

/**
 * Settle an employee's period: no PENDING spends; the decided rows since the last settlement get its id; the
 * settlement records opening, advances, spends, returns and the closing balance (= the account balance).
 */
export async function settle(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "custody.settle");
  const i = z.object({ employeeId: id, note: z.string().trim().max(500).optional().nullable() }).parse(raw);
  return db.$transaction(async (tx) => {
    await assertNotOwnAccount(tx, ctx, { employeeId: i.employeeId });
    const acc = await tx.custodyAccount.findUnique({ where: { employeeId: i.employeeId }, select: { id: true } });
    if (!acc) throw Conflict("CUSTODY_NOTHING", "مفيش حركات جديدة من آخر تسوية");
    await lockAccounts(tx, [acc.id]);
    const pending = await tx.custodyTransaction.count({ where: { accountId: acc.id, status: "PENDING" } });
    if (pending) throw Conflict("CUSTODY_PENDING", "فيه مصروفات لسه مستنية مراجعة");
    const rows = await tx.custodyTransaction.findMany({
      where: { accountId: acc.id, settlementId: null, status: { in: ["APPROVED", "REJECTED", "CANCELLED"] } },
      select: { id: true, type: true, status: true, amount: true, reversesTxId: true },
    });
    if (rows.length === 0) throw Conflict("CUSTODY_NOTHING", "مفيش حركات جديدة من آخر تسوية");
    const last = await tx.custodySettlement.findFirst({
      where: { accountId: acc.id },
      orderBy: { createdAt: "desc" },
      select: { closingBalance: true },
    });
    const total = (type: string) =>
      round2(
        rows
          .filter((r) => r.status === "APPROVED" && r.type === type)
          .reduce((s, r) => s.plus(D(r.amount.toString()).times(r.reversesTxId ? -1 : 1)), D("0")),
      );
    const opening = round2(last?.closingBalance ?? "0");
    const advances = total("ADVANCE");
    const spends = total("SPEND");
    const returns = total("RETURN");
    const closing = round2(opening.plus(advances).minus(spends).minus(returns));
    const balance = await tx.custodyAccount.findUniqueOrThrow({ where: { id: acc.id }, select: { balance: true } });
    if (!closing.eq(D(balance.balance.toString())))
      throw Conflict("CUSTODY_MISMATCH", "الرصيد مش مطابق للحركات؛ راجع التصحيحات");
    if (advances.isNegative() || spends.isNegative() || returns.isNegative())
      throw Conflict("CUSTODY_MISMATCH", "تصحيح لحركة من فترة قديمة؛ سجّل حركة جديدة بدل التصحيح");
    const st = await tx.custodySettlement.create({
      data: {
        accountId: acc.id,
        openingBalance: opening,
        advances,
        spends,
        returns,
        closingBalance: closing,
        note: i.note ?? null,
        createdById: ctx.userId,
        // taken after the account lock (the column default is the transaction start), so the chain stays ordered
        createdAt: new Date(),
      },
      select: { id: true },
    });
    await tx.custodyTransaction.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { settlementId: st.id },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "custody.settle",
      entityType: "CustodySettlement",
      entityId: st.id,
      after: { closing: closing.toFixed(2), rows: rows.length },
    });
    return { settlementId: st.id, closing: closing.toFixed(2) };
  });
}

/**
 * Payroll (phase 8): a CUSTODY deduction on a payslip becomes an APPROVED RETURN when its run locks — once per line
 * (unique payslipLineId). Called inside the lock transaction (run → custody accounts).
 */
export async function postPayrollReturnInTx(
  tx: Tx,
  i: { employeeId: string; amount: string; payslipLineId: string; actorId: string; note: string },
) {
  const done = await tx.custodyTransaction.findUnique({
    where: { payslipLineId: i.payslipLineId },
    select: { id: true, amount: true },
  });
  if (done) return { txId: done.id, replay: true, posted: done.amount.toFixed(2), short: "0.00" };
  const acc = await accountOf(tx, i.employeeId);
  await lockAccounts(tx, [acc.id]);
  // the balance may have dropped since review (a settlement, a return): deduct no more than what is held now
  const bal = await tx.custodyAccount.findUniqueOrThrow({ where: { id: acc.id }, select: { balance: true } });
  const held = D(bal.balance.toString()).isNegative() ? D("0") : D(bal.balance.toString());
  const want = round2(i.amount);
  const posted = round2(want.gt(held) ? held : want);
  const short = round2(want.minus(posted));
  if (!posted.gt(0)) return { txId: null, replay: false, posted: "0.00", short: short.toFixed(2) };
  const t = await tx.custodyTransaction.create({
    data: {
      accountId: acc.id,
      type: "RETURN",
      status: "APPROVED",
      amount: posted,
      note: i.note,
      occurredAt: new Date(),
      reviewedById: i.actorId,
      reviewedAt: new Date(),
      createdById: i.actorId,
      payslipLineId: i.payslipLineId,
    },
    select: { id: true },
  });
  await moveBalance(tx, acc.id, signedMoney(posted, -1));
  await audit(tx, {
    actorId: i.actorId,
    action: "custody.return",
    entityType: "CustodyTransaction",
    entityId: t.id,
    after: {
      employeeId: i.employeeId,
      amount: posted.toFixed(2),
      short: short.toFixed(2),
      payslipLineId: i.payslipLineId,
    },
  });
  return { txId: t.id, replay: false, posted: posted.toFixed(2), short: short.toFixed(2) };
}

/** A payroll deduction that a dispute found too large, after its run locked: the difference is held as custody again. */
export async function postPayrollRefundInTx(
  tx: Tx,
  i: { employeeId: string; amount: string; actorId: string; note: string },
) {
  const acc = await accountOf(tx, i.employeeId);
  await lockAccounts(tx, [acc.id]);
  const now = new Date();
  const t = await tx.custodyTransaction.create({
    data: {
      accountId: acc.id,
      type: "ADVANCE",
      status: "APPROVED",
      amount: i.amount,
      note: i.note,
      occurredAt: now,
      reviewedById: i.actorId,
      reviewedAt: now,
      createdById: i.actorId,
    },
    select: { id: true },
  });
  await moveBalance(tx, acc.id, round2(i.amount));
  await audit(tx, {
    actorId: i.actorId,
    action: "custody.advance",
    entityType: "CustodyTransaction",
    entityId: t.id,
    after: { employeeId: i.employeeId, amount: i.amount, note: i.note },
  });
}

/** Payroll lock: every needed custody account locked up front, sorted (the documented custody lock order). */
export async function lockCustodyAccountsOf(tx: Tx, employeeIds: string[]) {
  const ids: string[] = [];
  for (const e of [...new Set(employeeIds)].sort()) ids.push((await accountOf(tx, e)).id);
  await lockAccounts(tx, ids);
}

/** The approved custody balance of an employee (0 without an account). */
export async function custodyBalanceOf(tx: Tx, employeeId: string) {
  const a = await tx.custodyAccount.findUnique({ where: { employeeId }, select: { balance: true } });
  return round2(a?.balance ?? "0");
}
