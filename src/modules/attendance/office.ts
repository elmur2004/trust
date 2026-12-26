/**
 * What the office writes by hand: leave and missions, a corrected day (ManualAttendance) and a person's phones.
 * Every write is audited and the affected days are derived again in the same transaction. A day inside an approved or
 * locked payroll run is refused. Nobody but the owner writes their own attendance.
 */
import "server-only";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, DomainError, NotFound, Validation } from "@/lib/errors";
import { addDays, asDbDate, cairoTimeToUtc, dateOnly, todayCairo } from "@/lib/time";
import { revokeAllSessions } from "@/modules/users/core";
import { frozenDays, lockEmployeeDay, rederiveInTx } from "./core";
import {
  addLeaveInput,
  cancelManualInput,
  deleteLeaveInput,
  deviceIdInput,
  manualDayInput,
  MAX_LEAVE_DAYS,
} from "./schema";

const locked = () => new DomainError("PAYROLL_DAY_LOCKED", "الشهر ده اتعتمد في المرتبات؛ مينفعش يتغير الحضور فيه", 423);

function datesBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The employee whose days are being written; refuses the caller's own file (except the owner). */
async function target(tx: Tx, ctx: Ctx, employeeId: string) {
  const e = await tx.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, userId: true, hireDate: true, endDate: true },
  });
  if (!e) throw NotFound("الموظف");
  if (e.userId === ctx.userId && ctx.role !== "OWNER") throw Conflict("OWN_ATTENDANCE", "مينفعش تعدّل حضورك بنفسك");
  return e;
}

function insideEmployment(e: { hireDate: Date; endDate: Date | null }, from: string, to: string) {
  if (from < dateOnly(e.hireDate) || (e.endDate && to > dateOnly(e.endDate)))
    throw Validation("التاريخ بره مدة شغل الموظف", [{ message: "OUTSIDE_EMPLOYMENT" }]);
}

const LONG = { timeout: 60_000 };

export async function addLeave(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "attendance.manage");
  const i = addLeaveInput.parse(raw);
  if (i.to > addDays(i.from, MAX_LEAVE_DAYS - 1))
    throw Validation("المدة طويلة قوي؛ سجّلها على مرتين", [{ message: "LEAVE_TOO_LONG" }]);
  const dates = datesBetween(i.from, i.to);
  return db.$transaction(async (tx) => {
    const e = await target(tx, ctx, i.employeeId);
    insideEmployment(e, i.from, i.to);
    for (const d of dates) await lockEmployeeDay(tx, e.id, d);
    if (await frozenDays(tx, i.from, i.to)) throw locked();
    const overlap = await tx.leaveRecord.findFirst({
      where: { employeeId: e.id, from: { lte: asDbDate(i.to) }, to: { gte: asDbDate(i.from) } },
      select: { id: true },
    });
    if (overlap) throw Conflict("LEAVE_OVERLAP", "فيه إجازة أو مأمورية متسجلة في نفس الأيام");
    const row = await tx.leaveRecord.create({
      data: {
        employeeId: e.id,
        from: asDbDate(i.from),
        to: asDbDate(i.to),
        type: i.type,
        note: i.note,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await rederiveInTx(tx, e.id, dates);
    await audit(tx, {
      actorId: ctx.userId,
      action: "attendance.leave",
      entityType: "LeaveRecord",
      entityId: row.id,
      after: { employeeId: e.id, from: i.from, to: i.to, type: i.type, note: i.note },
    });
    return { leaveId: row.id };
  }, LONG);
}

export async function deleteLeave(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "attendance.manage");
  const { leaveId } = deleteLeaveInput.parse(raw);
  return db.$transaction(async (tx) => {
    const row = await tx.leaveRecord.findUnique({ where: { id: leaveId } });
    if (!row) throw NotFound("الإجازة");
    const e = await target(tx, ctx, row.employeeId);
    const from = dateOnly(row.from);
    const to = dateOnly(row.to);
    const dates = datesBetween(from, to);
    for (const d of dates) await lockEmployeeDay(tx, e.id, d);
    if (await frozenDays(tx, from, to)) throw locked();
    const n = await tx.leaveRecord.deleteMany({ where: { id: leaveId } });
    if (n.count === 0) throw NotFound("الإجازة");
    await rederiveInTx(tx, e.id, dates);
    await audit(tx, {
      actorId: ctx.userId,
      action: "attendance.leave.delete",
      entityType: "LeaveRecord",
      entityId: leaveId,
      before: { employeeId: e.id, from, to, type: row.type, note: row.note },
    });
    return { deleted: true };
  }, LONG);
}

/** Cancels a live correction (the only change the database allows on one). */
async function cancelInTx(tx: Tx, ctx: Ctx, manualId: string, reason: string) {
  const n = await tx.manualAttendance.updateMany({
    where: { id: manualId, cancelledAt: null },
    data: { cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: reason },
  });
  if (n.count === 0) throw Conflict("MANUAL_CANCELLED", "التعديل ده اتلغى قبل كده");
  await audit(tx, {
    actorId: ctx.userId,
    action: "attendance.manual.cancel",
    entityType: "ManualAttendance",
    entityId: manualId,
    after: { reason },
  });
}

/** Records arrival and departure for a day; an earlier correction of the same day is cancelled, not edited. */
export async function saveManualDay(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "attendance.manage");
  const i = manualDayInput.parse(raw);
  const inAt = cairoTimeToUtc(i.workDate, i.inTime);
  const outAt = i.outTime ? cairoTimeToUtc(i.workDate, i.outTime) : null;
  const now = new Date();
  if (i.workDate > todayCairo() || inAt > now || (outAt && outAt > now))
    throw Validation("مينفعش تسجّل وقت لسه ما جاش", [{ message: "FUTURE_TIME" }]);
  return db.$transaction(async (tx) => {
    const e = await target(tx, ctx, i.employeeId);
    insideEmployment(e, i.workDate, i.workDate);
    await lockEmployeeDay(tx, e.id, i.workDate);
    if (await frozenDays(tx, i.workDate, i.workDate)) throw locked();
    const live = await tx.manualAttendance.findFirst({
      where: { employeeId: e.id, workDate: asDbDate(i.workDate), cancelledAt: null },
      select: { id: true },
    });
    if (live) await cancelInTx(tx, ctx, live.id, i.reason);
    const row = await tx.manualAttendance.create({
      data: {
        employeeId: e.id,
        workDate: asDbDate(i.workDate),
        inAt,
        outAt,
        reason: i.reason,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await rederiveInTx(tx, e.id, [i.workDate]);
    await audit(tx, {
      actorId: ctx.userId,
      action: "attendance.manual.create",
      entityType: "ManualAttendance",
      entityId: row.id,
      after: { employeeId: e.id, workDate: i.workDate, inTime: i.inTime, outTime: i.outTime ?? null, reason: i.reason },
    });
    return { manualId: row.id };
  });
}

export async function cancelManualDay(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "attendance.manage");
  const i = cancelManualInput.parse(raw);
  return db.$transaction(async (tx) => {
    const row = await tx.manualAttendance.findUnique({
      where: { id: i.manualId },
      select: { employeeId: true, workDate: true },
    });
    if (!row) throw NotFound("التعديل");
    const e = await target(tx, ctx, row.employeeId);
    const workDate = dateOnly(row.workDate);
    await lockEmployeeDay(tx, e.id, workDate);
    if (await frozenDays(tx, workDate, workDate)) throw locked();
    await cancelInTx(tx, ctx, i.manualId, i.reason);
    await rederiveInTx(tx, e.id, [workDate]);
    return { cancelled: true };
  });
}

// ───────────────────────── devices ─────────────────────────

/**
 * A lost, old or foreign phone: it can no longer pass as the person's and stops receiving notifications. When no
 * phone is left, every subscription of the user goes (ones saved without a device id cannot be told apart). A sign-in
 * does not say which phone it is on, so all of the person's end: whoever holds the phone needs the password again
 * (and the notifications can't be switched back on without it).
 */
export async function revokeDeviceInTx(tx: Tx, ctx: Ctx, deviceId: string) {
  const d = await tx.device.findUnique({ where: { id: deviceId }, select: { userId: true, revokedAt: true } });
  if (!d) throw NotFound("الموبايل");
  if (d.revokedAt) return;
  const now = new Date();
  await tx.device.update({ where: { id: deviceId }, data: { revokedAt: now, approved: false } });
  const left = await tx.device.count({ where: { userId: d.userId, revokedAt: null } });
  await tx.pushSubscription.updateMany({
    where: { userId: d.userId, disabledAt: null, ...(left ? { deviceId } : {}) },
    data: { disabledAt: now },
  });
  const revokedSessions = await revokeAllSessions(tx, d.userId);
  await audit(tx, {
    actorId: ctx.userId,
    action: "device.revoke",
    entityType: "Device",
    entityId: deviceId,
    after: { revokedSessions },
  });
}

export async function revokeDevice(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "attendance.manage");
  const { deviceId } = deviceIdInput.parse(raw);
  return db.$transaction(async (tx) => {
    await revokeDeviceInTx(tx, ctx, deviceId);
    return { revoked: true };
  });
}

export async function approveDevice(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "attendance.manage");
  const { deviceId } = deviceIdInput.parse(raw);
  return db.$transaction(async (tx) => {
    const d = await tx.device.findUnique({ where: { id: deviceId }, select: { userId: true, revokedAt: true } });
    if (!d) throw NotFound("الموبايل");
    if (d.revokedAt) throw Conflict("DEVICE_REVOKED", "الموبايل ده اتلغى قبل كده");
    if (d.userId === ctx.userId && ctx.role !== "OWNER") throw Conflict("OWN_ATTENDANCE", "مينفعش تعتمد موبايلك بنفسك");
    await tx.device.update({
      where: { id: deviceId },
      data: { approved: true, approvedById: ctx.userId, approvedAt: new Date() },
    });
    // the question the phone raised is answered
    await tx.attendanceException.updateMany({
      where: { dedupeKey: `NEW_DEVICE:${deviceId}`, status: "OPEN" },
      data: { status: "DISMISSED", resolutionKind: "DISMISS", resolvedById: ctx.userId, resolvedAt: new Date() },
    });
    await audit(tx, { actorId: ctx.userId, action: "device.approve", entityType: "Device", entityId: deviceId });
    return { approved: true };
  });
}

// ───────────────────────── calendar changes ─────────────────────────

/**
 * A holiday or a work schedule changed: derive the days already stored in the range again (approved payroll days are
 * left as they are). Only stored days, so a change never invents absences for days nobody was tracking. One
 * transaction per day: idempotent, and a long range never holds one lock for long. No permission check — callers do.
 */
export async function rederiveStored(f: { from: string; to: string; scheduleId?: string }) {
  const rows = await db.attendanceDay.findMany({
    where: {
      workDate: { gte: asDbDate(f.from), lte: asDbDate(f.to) },
      ...(f.scheduleId ? { employee: { scheduleId: f.scheduleId } } : {}),
    },
    orderBy: [{ employeeId: "asc" }, { workDate: "asc" }],
    select: { employeeId: true, workDate: true },
  });
  for (const r of rows) await db.$transaction((tx) => rederiveInTx(tx, r.employeeId, [dateOnly(r.workDate)]));
  return rows.length;
}
