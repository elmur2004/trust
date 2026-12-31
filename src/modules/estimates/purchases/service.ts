/**
 * The register of what the client buys for his own site. It never touches the company's books. Saving a paper brings
 * the open draft's "client materials" up to date; a version in review or sent keeps the figures it was frozen with,
 * and the next version picks up what came since. Lock order as everywhere: Estimate → version.
 */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { D, lineTotal, round2, round4, splitByAmounts, sum, type DecimalLike } from "@/lib/money";
import { asDbDate, dateOnly, todayCairo } from "@/lib/time";
import { draftVersion, log, recomputeTotals } from "../service";
import type { PaymentInput, PurchaseInput } from "./schema";
import { materialsByLine, syncClientMaterials } from "./sync";

async function lockEstimate(tx: Tx, estimateId: string) {
  const rows = await tx.$queryRaw<{ id: string; kind: string; clientId: string | null }[]>`
    SELECT "id", "kind"::text AS "kind", "clientId" FROM "Estimate" WHERE "id" = ${estimateId} FOR UPDATE`;
  if (!rows[0]) throw NotFound("المقايسة");
  if (rows[0].kind === "TEMPLATE") throw Validation("القالب مالوش عميل", [{ message: "TEMPLATE_NO_CLIENT" }]);
  return rows[0];
}

async function refreshDraft(tx: Tx, estimateId: string) {
  const draft = await tx.estimateVersion.findFirst({ where: { estimateId, status: "DRAFT" }, select: { id: true } });
  if (!draft) return;
  await draftVersion(tx, draft.id);
  if (await syncClientMaterials(tx, draft.id)) await recomputeTotals(tx, draft.id);
}

const keysOf = (lines: { lineKey: string | null }[]) =>
  new Set(lines.flatMap((l) => (l.lineKey === null ? [] : [l.lineKey])));

/** A paper as the audit log keeps it: enough to put it back by hand. */
const audited = (p: {
  id: string;
  kind: string;
  state: string;
  supplierName: string;
  number: string | null;
  date: Date | null;
  netTotal: DecimalLike;
  assetId: string | null;
  lines: { descriptionAr: string; lineKey: string | null; netAmount: DecimalLike }[];
}) => ({
  purchaseId: p.id,
  supplier: p.supplierName,
  number: p.number,
  date: p.date ? dateOnly(p.date) : null,
  kind: p.kind,
  state: p.state,
  netTotal: p.netTotal,
  assetId: p.assetId,
  lines: p.lines.map((l) => ({ name: l.descriptionAr, lineKey: l.lineKey, net: l.netAmount })),
});

/** The lines a paper can be for: those of the newest version (older ones may still carry keys nothing follows). */
export async function openKeys(tx: Tx | typeof db, estimateId: string) {
  const last = await tx.estimateVersion.findFirst({
    where: { estimateId },
    orderBy: { versionNo: "desc" },
    select: {
      lines: {
        orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }, { id: "asc" }],
        select: { id: true, lineKey: true, descriptionSnapshotAr: true, section: { select: { titleAr: true } } },
      },
    },
  });
  return (last?.lines ?? []).map((l) => ({
    key: l.lineKey ?? l.id,
    label: l.descriptionSnapshotAr,
    section: l.section.titleAr,
  }));
}

/** Records a paper or replaces it with its lines. The net total is spread over the lines as its discount was. */
export async function savePurchase(ctx: Ctx, input: PurchaseInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(
    async (tx) => {
      const est = await lockEstimate(tx, input.estimateId);
      if (!input.id && input.clientMutationId) {
        const same = await tx.clientPurchase.findUnique({ where: { clientMutationId: input.clientMutationId } });
        if (same && (same.estimateId !== input.estimateId || same.createdById !== ctx.userId))
          throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
        if (same) return { purchaseId: same.id };
      }
      const old = input.id
        ? await tx.clientPurchase.findUnique({ where: { id: input.id }, include: { lines: true, payments: true } })
        : null;
      if (input.id && old?.estimateId !== input.estimateId) throw NotFound("الفاتورة");
      if (old && input.seen && input.seen !== old.updatedAt.toISOString())
        throw Conflict("PURCHASE_CHANGED", "حد تاني عدّل الورقة دي، حدّث الصفحة");
      if (input.assetId && input.assetId !== old?.assetId) {
        const a = await tx.mediaAsset.findUnique({ where: { id: input.assetId }, select: { clientId: true } });
        if (!a?.clientId || a.clientId !== est.clientId)
          throw Validation("المرفق مش صالح", [{ message: "ATTACHMENT_INVALID" }]);
      }
      const keys = keysOf(input.lines.map((l) => ({ lineKey: l.lineKey ?? null })));
      if (keys.size) {
        // a line removed since keeps its paper readable and editable: its money shows as on no line
        const own = new Set([...(await openKeys(tx, input.estimateId)).map((l) => l.key), ...keysOf(old?.lines ?? [])]);
        if ([...keys].some((k) => !own.has(k))) throw NotFound("البند");
      }
      const amounts = input.lines.map((l) => lineTotal(l.qty, l.unitPrice));
      const linesTotal = sum(amounts);
      const net = input.state === "NO_VALUE" ? D("0") : input.netTotal ? round2(input.netTotal) : linesTotal;
      if (net.isZero() && input.state === "COUNTED")
        throw Validation("اكتب قيمة الفاتورة", [{ message: "PURCHASE_NO_VALUE" }]);
      const shares = splitByAmounts(net, amounts);
      const data = {
        kind: input.kind,
        state: input.state,
        supplierName: input.supplierName,
        number: input.number ?? null,
        date: input.date ? asDbDate(input.date) : null,
        linesTotal,
        netTotal: net,
        note: input.note ?? null,
        assetId: input.assetId ?? null,
      };
      const row = old
        ? await tx.clientPurchase.update({ where: { id: old.id }, data, select: { id: true } })
        : await tx.clientPurchase.create({
            data: {
              ...data,
              estimateId: input.estimateId,
              clientMutationId: input.clientMutationId ?? null,
              createdById: ctx.userId,
            },
            select: { id: true },
          });
      if (old) await tx.clientPurchaseLine.deleteMany({ where: { purchaseId: old.id } });
      const lines = input.lines.map((l, i) => ({
        purchaseId: row.id,
        code: l.code ?? null,
        descriptionAr: l.descriptionAr,
        unitCode: l.unitCode ?? null,
        qty: D(l.qty),
        unitPrice: round4(l.unitPrice),
        amount: amounts[i]!,
        netAmount: shares[i]!,
        lineKey: l.lineKey ?? null,
        sortOrder: i,
      }));
      if (lines.length) await tx.clientPurchaseLine.createMany({ data: lines });
      await refreshDraft(tx, input.estimateId);
      await log(
        tx,
        ctx,
        "estimate.purchase.save",
        "Estimate",
        input.estimateId,
        old ? audited(old) : null,
        audited({ ...data, id: row.id, lines }),
      );
      return { purchaseId: row.id };
    },
    { timeout: 30_000 },
  );
}

export async function deletePurchase(ctx: Ctx, purchaseId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const head = await tx.clientPurchase.findUnique({ where: { id: purchaseId }, select: { estimateId: true } });
    if (!head) throw NotFound("الفاتورة");
    await lockEstimate(tx, head.estimateId);
    const p = await tx.clientPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
      include: { lines: true, _count: { select: { payments: true } } },
    });
    if (p._count.payments) throw Conflict("PURCHASE_HAS_PAYMENTS", "على الفاتورة دي مدفوعات: امسحها الأول");
    await tx.clientPurchase.delete({ where: { id: purchaseId } });
    await refreshDraft(tx, p.estimateId);
    await log(tx, ctx, "estimate.purchase.delete", "Estimate", p.estimateId, audited(p), null);
    return { estimateId: p.estimateId };
  });
}

/** A payment the client made on one of his papers (they pay the supplier; the company only keeps track). */
export async function addPurchasePayment(ctx: Ctx, input: PaymentInput) {
  assertCan(ctx, "estimate.edit");
  if (input.date > todayCairo()) throw Validation("التاريخ في المستقبل", [{ message: "DATE_IN_FUTURE" }]);
  return db.$transaction(async (tx) => {
    const p = await tx.clientPurchase.findUnique({ where: { id: input.purchaseId }, select: { estimateId: true } });
    if (!p) throw NotFound("الفاتورة");
    await lockEstimate(tx, p.estimateId);
    if (input.clientMutationId) {
      const same = await tx.clientPurchasePayment.findUnique({ where: { clientMutationId: input.clientMutationId } });
      if (same && (same.purchaseId !== input.purchaseId || same.createdById !== ctx.userId))
        throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
      if (same) return { paymentId: same.id };
    }
    const row = await tx.clientPurchasePayment.create({
      data: {
        purchaseId: input.purchaseId,
        date: asDbDate(input.date),
        amount: round2(input.amount),
        method: input.method ?? null,
        reference: input.reference ?? null,
        note: input.note ?? null,
        clientMutationId: input.clientMutationId ?? null,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await log(tx, ctx, "estimate.purchase.payment", "Estimate", p.estimateId, null, {
      purchaseId: input.purchaseId,
      paymentId: row.id,
      amount: input.amount,
      date: input.date,
    });
    return { paymentId: row.id };
  });
}

export async function deletePurchasePayment(ctx: Ctx, paymentId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const row = await tx.clientPurchasePayment.findUnique({
      where: { id: paymentId },
      select: { purchaseId: true, amount: true, purchase: { select: { estimateId: true } } },
    });
    if (!row) throw NotFound("الدفعة");
    await lockEstimate(tx, row.purchase.estimateId);
    await tx.clientPurchasePayment.delete({ where: { id: paymentId } });
    await log(
      tx,
      ctx,
      "estimate.purchase.payment",
      "Estimate",
      row.purchase.estimateId,
      { purchaseId: row.purchaseId, paymentId, amount: row.amount },
      null,
    );
    return { purchaseId: row.purchaseId };
  });
}

/** What a line's materials are expected to cost the client, typed before he has bought them. */
export async function setClientMaterials(ctx: Ctx, input: { lineId: string; amount: string }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const l = await tx.estimateLine.findUnique({
      where: { id: input.lineId },
      select: { versionId: true, lineKey: true, clientMaterialsCost: true },
    });
    if (!l) throw NotFound("البند");
    const v = await draftVersion(tx, l.versionId);
    if ((await materialsByLine(tx, v.estimateId)).has(l.lineKey ?? input.lineId))
      throw Conflict("MATERIALS_FROM_PURCHASES", "قيمة الخامات دي جاية من أوراق مشتريات العميل: عدّلها من هناك");
    await tx.estimateLine.update({
      where: { id: input.lineId },
      data: { clientMaterialsCost: round2(input.amount), clientMaterialsFromPapers: false },
    });
    await recomputeTotals(tx, v.id);
    await log(
      tx,
      ctx,
      "estimate.edit",
      "EstimateLine",
      input.lineId,
      { clientMaterialsCost: l.clientMaterialsCost },
      { clientMaterialsCost: input.amount },
    );
    return { lineId: input.lineId };
  });
}
