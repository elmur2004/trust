/**
 * Overtime (phase 8 Q9): HR/the manager records overtime for an employee and day (capped at the minutes measured
 * after the schedule end when the day has a check-out); the manager or owner approves it — never their own, never
 * one they recorded (the owner excepted). Only APPROVED requests reach payroll. Frozen with the payroll period (DB).
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Conflict, Forbidden, Locked, NotFound, Validation } from "@/lib/errors";
import { asDbDate, cairoTimeToUtc, dateOnly, todayCairo } from "@/lib/time";
import { notifyRoles } from "@/modules/notifications/service";

const id = z.string().min(1).max(64);

const requestInput = z.object({
  employeeId: id,
  workDate: z.iso.date(),
  minutes: z.number().int().min(1).max(720),
  reason: z.string().trim().min(3).max(500),
  clientMutationId: z.string().uuid().optional().nullable(),
});

export async function requestOvertime(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "overtime.request");
  const i = requestInput.parse(raw);
  if (i.clientMutationId) {
    const prev = await db.overtimeRequest.findUnique({ where: { clientMutationId: i.clientMutationId } });
    if (prev) {
      if (prev.createdById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
      return { requestId: prev.id, replay: true };
    }
  }
  if (i.workDate > todayCairo())
    throw Validation("مينفعش تسجل أوفر تايم ليوم لسه ماجاش", [{ path: ["workDate"], message: "FUTURE_DATE" }]);
  const emp = await db.employee.findUnique({
    where: { id: i.employeeId },
    select: { id: true, fullName: true, userId: true, schedule: { select: { endTime: true } } },
  });
  if (!emp) throw NotFound("الموظف");
  const day = await db.attendanceDay.findUnique({
    where: { employeeId_workDate: { employeeId: emp.id, workDate: asDbDate(i.workDate) } },
    select: { lastOut: true },
  });
  // someone with the app checks out: overtime without a real check-out that day (none, or closed by the system
  // or by a manager afterwards) cannot be verified
  const autoClosed = emp.userId
    ? await db.attendanceSession.count({
        where: {
          userId: emp.userId,
          workDate: asDbDate(i.workDate),
          OR: [{ autoClosed: true }, { closedById: { not: null } }],
        },
      })
    : 0;
  if (emp.userId && (!day?.lastOut || autoClosed > 0))
    throw Validation("مفيش تشيك أوت متسجل اليوم ده", [{ path: ["workDate"], message: "OVERTIME_NO_CHECKOUT" }]);
  if (day?.lastOut && emp.schedule) {
    const end = cairoTimeToUtc(i.workDate, emp.schedule.endTime);
    const measured = Math.max(0, Math.floor((day.lastOut.getTime() - end.getTime()) / 60_000));
    if (i.minutes > measured)
      throw Validation("الدقايق أكتر من اللي اتسجل بعد نهاية الدوام", [
        { path: ["minutes"], message: "OVERTIME_OVER_MEASURED", measured },
      ]);
  }
  return db
    .$transaction(async (tx) => {
      const r = await tx.overtimeRequest.create({
        data: {
          employeeId: emp.id,
          workDate: asDbDate(i.workDate),
          minutes: i.minutes,
          reason: i.reason,
          createdById: ctx.userId,
          clientMutationId: i.clientMutationId ?? null,
        },
        select: { id: true },
      });
      await audit(tx, {
        actorId: ctx.userId,
        action: "overtime.request",
        entityType: "OvertimeRequest",
        entityId: r.id,
        after: { employeeId: emp.id, workDate: i.workDate, minutes: i.minutes },
      });
      await notifyRoles(
        tx,
        ["MANAGER", "OWNER"],
        {
          type: "overtime.request",
          title: "أوفر تايم محتاج موافقة",
          body: `${emp.fullName} — ${i.minutes} دقيقة`,
          url: "/payroll/overtime",
        },
        { exceptUserId: ctx.userId },
      );
      return { requestId: r.id, replay: false };
    })
    .catch((e: unknown) => {
      if ((e as { code?: string }).code === "P2002")
        throw Conflict("OVERTIME_EXISTS", "فيه أوفر تايم متسجل لليوم ده بالفعل");
      if (String((e as Error).message).includes("immutable")) throw Locked("الشهر ده اتعتمد في المرتبات");
      throw e;
    });
}

export async function decideOvertime(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "overtime.approve");
  const i = z
    .object({
      requestId: id,
      decision: z.enum(["APPROVED", "REJECTED"]),
      note: z.string().trim().max(500).optional().nullable(),
    })
    .superRefine((v, c) => {
      if (v.decision === "REJECTED" && !v.note?.trim())
        c.addIssue({ code: "custom", path: ["note"], message: "REJECT_REASON" });
    })
    .parse(raw);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "OvertimeRequest" WHERE "id" = ${i.requestId} FOR UPDATE`;
    if (!rows[0]) throw NotFound("الطلب");
    const r = await tx.overtimeRequest.findUniqueOrThrow({
      where: { id: i.requestId },
      select: { status: true, createdById: true, workDate: true, employee: { select: { userId: true } } },
    });
    if (r.status !== "PENDING") throw Conflict("OVERTIME_DECIDED", "الطلب اتقرر قبل كده");
    if (r.employee.userId === ctx.userId) throw Forbidden();
    if (r.createdById === ctx.userId && ctx.role !== "OWNER") throw Forbidden(); // four eyes
    await tx.overtimeRequest.update({
      where: { id: i.requestId },
      data: { status: i.decision, decidedById: ctx.userId, decidedAt: new Date(), decisionNote: i.note ?? null },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "overtime.decide",
      entityType: "OvertimeRequest",
      entityId: i.requestId,
      after: { decision: i.decision, workDate: dateOnly(r.workDate), note: i.note ?? null },
    });
    return { status: i.decision };
  });
}
