/**
 * Payment milestones by hand (docs/modules/09 "Client finance": "from estimate schedule or manual"): added, edited,
 * dated and removed while they have no live invoice. Lock order: project (shared) → milestone.
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound } from "@/lib/errors";
import { D, round2, zMoneyPositive } from "@/lib/money";
import { asDbDate } from "@/lib/time";
import { assertInvoiceable } from "./payments";

const id = z.string().min(1).max(64);

const input = z.object({
  projectId: id,
  milestoneId: id.optional().nullable(),
  label: z.string().trim().min(2).max(120),
  amount: zMoneyPositive,
  dueDate: z.iso.date().optional().nullable(),
});

async function lockedMilestone(tx: Tx, milestoneId: string) {
  await tx.$queryRaw`SELECT "id" FROM "PaymentMilestone" WHERE "id" = ${milestoneId} FOR UPDATE`;
  const m = await tx.paymentMilestone.findUnique({
    where: { id: milestoneId },
    select: {
      projectId: true,
      label: true,
      amount: true,
      percent: true,
      dueDate: true,
      invoices: { select: { status: true } },
    },
  });
  if (!m) throw NotFound("الدفعة");
  if (m.invoices.some((i) => i.status !== "VOID")) throw Conflict("MILESTONE_INVOICED", "الدفعة دي ليها فاتورة بالفعل");
  return m;
}

export async function saveMilestone(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = input.parse(raw);
  const data = {
    label: i.label,
    amount: round2(i.amount),
    dueDate: i.dueDate ? asDbDate(i.dueDate) : null,
  };
  return db.$transaction(async (tx) => {
    await assertInvoiceable(tx, i.projectId);
    let milestoneId = i.milestoneId ?? null;
    let before: object | undefined;
    if (milestoneId) {
      const m = await lockedMilestone(tx, milestoneId);
      if (m.projectId !== i.projectId) throw NotFound("الدفعة");
      before = { label: m.label, amount: m.amount.toFixed(2), dueDate: m.dueDate };
      // the estimate's percentage no longer describes an amount typed by hand
      const changed = !D(m.amount.toString()).eq(data.amount);
      await tx.paymentMilestone.update({
        where: { id: milestoneId },
        data: { ...data, ...(changed ? { percent: null } : {}) },
      });
    } else {
      const last = await tx.paymentMilestone.aggregate({
        where: { projectId: i.projectId },
        _max: { sortOrder: true },
      });
      milestoneId = (
        await tx.paymentMilestone.create({
          data: { ...data, projectId: i.projectId, sortOrder: (last._max.sortOrder ?? 0) + 1 },
          select: { id: true },
        })
      ).id;
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "milestone.save",
      entityType: "PaymentMilestone",
      entityId: milestoneId,
      before,
      after: { projectId: i.projectId, label: i.label, amount: data.amount.toFixed(2), dueDate: i.dueDate ?? null },
    });
    return { milestoneId };
  });
}

export async function deleteMilestone(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = z.object({ milestoneId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const m = await lockedMilestone(tx, i.milestoneId);
    // a voided invoice still names it: the record stays
    if (m.invoices.length) throw Conflict("MILESTONE_HAS_HISTORY", "الدفعة دي ليها فاتورة ملغاة؛ عدّلها بدل المسح");
    await tx.paymentMilestone.delete({ where: { id: i.milestoneId } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "milestone.delete",
      entityType: "PaymentMilestone",
      entityId: i.milestoneId,
      before: { projectId: m.projectId, label: m.label, amount: m.amount.toFixed(2) },
    });
    return { milestoneId: i.milestoneId };
  });
}
