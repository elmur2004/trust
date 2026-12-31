/**
 * Overtime (phase 8 Q9): HR/the manager records overtime for an employee and day (capped at the minutes measured
 * after the schedule end when the day has a check-out); the manager or owner approves it — never their own, never
 * one they recorded (the owner excepted). Only APPROVED requests reach payroll. Frozen with the payroll period (DB).
 * The request keeps the schedule it was recorded under: a schedule changed later never changes its limit or its rate.
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, Locked, NotFound, Validation } from "@/lib/errors";
import { asDbDate, dateOnly, todayCairo } from "@/lib/time";
import { notifyRoles } from "@/modules/notifications/service";
import { measuredOvertime } from "./measured";

const id = z.string().min(1).max(64);

const requestInput = z.object({
  employeeId: id,
  workDate: z.iso.date(),
  minutes: z.number().int().min(1).max(720),
  reason: z.string().trim().min(3).max(500),
  clientMutationId: z.string().uuid().optional().nullable(),
});

type MeasuredEmployee = { id: string; userId: string | null };

/** Reads the day as it stands now and measures it after `scheduleEnd` (see measured.ts). */
export async function measuredNow(
  client: Tx | typeof db,
  emp: MeasuredEmployee,
  workDate: string,
  scheduleEnd: string | null,
) {
  const where = { employeeId: emp.id, workDate: asDbDate(workDate) };
  const day = await client.attendanceDay.findUnique({
    where: { employeeId_workDate: where },
    select: { lastOut: true },
  });
  const manual = await client.manualAttendance.findFirst({
    where: { ...where, cancelledAt: null },
    select: { outAt: true },
  });
  const autoClosed =
    emp.userId && !manual
      ? await client.attendanceSession.count({
          where: {
            userId: emp.userId,
            workDate: asDbDate(workDate),
            OR: [{ autoClosed: true }, { closedById: { not: null } }],
          },
        })
      : 0;
  return measuredOvertime({
    workDate,
    hasUser: !!emp.userId,
    scheduleEnd,
    manual,
    lastOut: day?.lastOut ?? null,
    autoClosed: autoClosed > 0,
  });
}

/** Refuses minutes the day does not show, or a day with no usable departure (checked again at approval). */
async function assertMeasured(
  client: Tx | typeof db,
  emp: MeasuredEmployee,
  r: { workDate: string; minutes: number; scheduleEnd: string | null },
) {
  const measured = await measuredNow(client, emp, r.workDate, r.scheduleEnd);
  if (measured === "unverified")
    throw Validation("مفيش تشيك أوت متسجل اليوم ده", [{ path: ["workDate"], message: "OVERTIME_NO_CHECKOUT" }]);
  if (measured !== null && r.minutes > measured)
    throw Validation("الدقايق أكتر من اللي اتسجل بعد نهاية الدوام", [
      { path: ["minutes"], message: "OVERTIME_OVER_MEASURED", measured },
    ]);
}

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
    select: {
      id: true,
      fullName: true,
      userId: true,
      hireDate: true,
      endDate: true,
      schedule: { select: { startTime: true, endTime: true } },
    },
  });
  if (!emp) throw NotFound("الموظف");
  if (i.workDate < dateOnly(emp.hireDate) || (emp.endDate && i.workDate > dateOnly(emp.endDate)))
    throw Validation("التاريخ بره مدة شغل الموظف", [{ path: ["workDate"], message: "OUTSIDE_EMPLOYMENT" }]);
  const scheduleEnd = emp.schedule?.endTime ?? null;
  await assertMeasured(db, emp, { workDate: i.workDate, minutes: i.minutes, scheduleEnd });
  return db
    .$transaction(async (tx) => {
      const r = await tx.overtimeRequest.create({
        data: {
          employeeId: emp.id,
          workDate: asDbDate(i.workDate),
          minutes: i.minutes,
          reason: i.reason,
          scheduleStart: emp.schedule?.startTime ?? null,
          scheduleEnd,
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
      select: {
        status: true,
        createdById: true,
        workDate: true,
        minutes: true,
        scheduleEnd: true,
        employee: { select: { id: true, userId: true } },
      },
    });
    if (r.status !== "PENDING") throw Conflict("OVERTIME_DECIDED", "الطلب اتقرر قبل كده");
    if (r.employee.userId === ctx.userId) throw Forbidden();
    if (r.createdById === ctx.userId && ctx.role !== "OWNER") throw Forbidden(); // four eyes
    // the day may have been corrected since the request was recorded
    if (i.decision === "APPROVED") await assertMeasured(tx, r.employee, { ...r, workDate: dateOnly(r.workDate) });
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

/**
 * A request typed by mistake. Pending: whoever recorded it cancels their own. Approved: someone who may approve
 * overtime takes it back with a reason, while payroll has not frozen that day; a corrected one can then be recorded.
 */
export async function cancelOvertime(ctx: Ctx, raw: unknown) {
  const i = z.object({ requestId: id, reason: z.string().trim().max(500).optional().nullable() }).parse(raw);
  return db
    .$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "OvertimeRequest" WHERE "id" = ${i.requestId} FOR UPDATE`;
      if (!rows[0]) throw NotFound("الطلب");
      const r = await tx.overtimeRequest.findUniqueOrThrow({
        where: { id: i.requestId },
        select: { status: true, createdById: true, workDate: true, employee: { select: { userId: true } } },
      });
      const now = new Date();
      if (r.status === "PENDING") {
        assertCan(ctx, "overtime.request");
        if (r.createdById !== ctx.userId) throw Forbidden();
        await tx.overtimeRequest.update({
          where: { id: i.requestId },
          data: { status: "CANCELLED", decidedById: ctx.userId, decidedAt: now, decisionNote: i.reason || null },
        });
      } else if (r.status === "APPROVED") {
        assertCan(ctx, "overtime.approve");
        if (r.employee.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
        if (!i.reason) throw Validation("اكتب السبب", [{ path: ["reason"], message: "REASON_REQUIRED" }]);
        await tx.overtimeRequest.update({
          where: { id: i.requestId },
          data: { status: "CANCELLED", cancelledAt: now, cancelledById: ctx.userId, cancelReason: i.reason },
        });
      } else throw Conflict("OVERTIME_DECIDED", "الطلب اتقرر قبل كده");
      await audit(tx, {
        actorId: ctx.userId,
        action: "overtime.cancel",
        entityType: "OvertimeRequest",
        entityId: i.requestId,
        before: { status: r.status },
        after: { workDate: dateOnly(r.workDate), reason: i.reason ?? null },
      });
      return { status: "CANCELLED" as const };
    })
    .catch((e: unknown) => {
      if (String((e as Error).message).includes("immutable")) throw Locked("الشهر ده اتعتمد في المرتبات");
      throw e;
    });
}
