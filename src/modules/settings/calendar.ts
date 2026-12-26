/**
 * The working calendar (docs/modules/11 "Settings"): public holidays and the work schedules (hours, grace, weekend).
 * A holiday inside a payroll month the owner approved is refused by the DB (it would change approved pay).
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Locked, NotFound } from "@/lib/errors";
import { addDays, asDbDate, dateOnly, todayCairo } from "@/lib/time";
import { rederiveStored } from "@/modules/attendance/office";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "TIME_FORMAT");
const TIME_ORDER = { path: ["endTime"], message: "TIME_ORDER" };
const frozen = (e: unknown) => {
  if (String((e as Error).message).includes("immutable")) throw Locked("الشهر ده اتعتمد في المرتبات؛ مينفعش يتغير");
  if ((e as { code?: string }).code === "P2002") throw Conflict("HOLIDAY_EXISTS", "فيه إجازة في اليوم ده بالفعل");
  throw e;
};

export async function calendar(ctx: Ctx) {
  assertCan(ctx, "settings.manage");
  const [holidays, schedules] = await Promise.all([
    db.holiday.findMany({ orderBy: { date: "desc" }, take: 60 }),
    db.workSchedule.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }),
  ]);
  return {
    holidays: holidays.map((h) => ({ id: h.id, date: dateOnly(h.date), name: h.name })),
    schedules: schedules.map((s) => ({
      id: s.id,
      name: s.name,
      startTime: s.startTime,
      endTime: s.endTime,
      graceMinutes: s.graceMinutes,
      weekendDays: s.weekendDays,
      employees: s._count.employees,
    })),
  };
}

export async function addHoliday(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "settings.manage");
  const i = z.object({ date: z.iso.date(), name: z.string().trim().min(2).max(80) }).parse(raw);
  const made = await db
    .$transaction(async (tx) => {
      const h = await tx.holiday.create({ data: { date: asDbDate(i.date), name: i.name }, select: { id: true } });
      await audit(tx, {
        actorId: ctx.userId,
        action: "settings.change",
        entityType: "Holiday",
        entityId: h.id,
        after: i,
      });
      return { holidayId: h.id };
    })
    .catch(frozen);
  await rederiveStored({ from: i.date, to: i.date });
  return made;
}

export async function removeHoliday(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "settings.manage");
  const { holidayId } = z.object({ holidayId: z.string().min(1).max(64) }).parse(raw);
  const date = await db
    .$transaction(async (tx) => {
      const h = await tx.holiday.findUnique({ where: { id: holidayId } });
      if (!h) throw NotFound("الإجازة");
      await tx.holiday.delete({ where: { id: holidayId } });
      await audit(tx, {
        actorId: ctx.userId,
        action: "settings.change",
        entityType: "Holiday",
        entityId: holidayId,
        before: { date: dateOnly(h.date), name: h.name },
        after: { removed: true },
      });
      return dateOnly(h.date);
    })
    .catch(frozen);
  await rederiveStored({ from: date, to: date });
  return { removed: true };
}

const scheduleFields = {
  startTime: hhmm,
  endTime: hhmm,
  graceMinutes: z.number().int().min(0).max(120),
  weekendDays: z.array(z.number().int().min(0).max(6)).max(3),
};
const scheduleName = z.string().trim().min(2).max(60);
const timeOrder = [(v: { startTime: string; endTime: string }) => v.endTime > v.startTime, TIME_ORDER] as const;
const days = (d: number[]) => [...new Set(d)].sort();

/** Two schedules with one name cannot be told apart on an employee file (the lock serialises concurrent saves). */
async function assertNameFree(tx: Tx, name: string, exceptId?: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('work-schedule-name'))`;
  const other = await tx.workSchedule.findFirst({
    where: { name, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (other) throw Conflict("SCHEDULE_EXISTS", "فيه دوام بنفس الاسم");
}

export async function createSchedule(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "settings.manage");
  const i = z
    .object({ name: scheduleName, ...scheduleFields })
    .refine(...timeOrder)
    .parse(raw);
  return db.$transaction(async (tx) => {
    await assertNameFree(tx, i.name);
    const made = await tx.workSchedule.create({
      data: { ...i, weekendDays: days(i.weekendDays) },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "settings.change",
      entityType: "WorkSchedule",
      entityId: made.id,
      after: i,
    });
    return { scheduleId: made.id };
  });
}

export async function deleteSchedule(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "settings.manage");
  const { scheduleId } = z.object({ scheduleId: z.string().min(1).max(64) }).parse(raw);
  return db.$transaction(async (tx) => {
    // the row lock keeps an employee from being put on it while it goes
    await tx.$queryRaw`SELECT "id" FROM "WorkSchedule" WHERE "id" = ${scheduleId} FOR UPDATE`;
    const s = await tx.workSchedule.findUnique({
      where: { id: scheduleId },
      include: { _count: { select: { employees: true } } },
    });
    if (!s) throw NotFound("الدوام");
    if (s._count.employees) throw Conflict("SCHEDULE_IN_USE", "فيه موظفين على الدوام ده");
    await tx.workSchedule.delete({ where: { id: scheduleId } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "settings.change",
      entityType: "WorkSchedule",
      entityId: scheduleId,
      before: { name: s.name, startTime: s.startTime, endTime: s.endTime, weekendDays: s.weekendDays },
      after: { removed: true },
    });
    return { removed: true };
  });
}

export async function saveSchedule(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "settings.manage");
  const i = z
    .object({ scheduleId: z.string().min(1).max(64), name: scheduleName.optional(), ...scheduleFields })
    .refine(...timeOrder)
    .parse(raw);
  const saved = await db.$transaction(async (tx) => {
    const before = await tx.workSchedule.findUnique({ where: { id: i.scheduleId } });
    if (!before) throw NotFound("الدوام");
    const { scheduleId, ...data } = i;
    if (data.name && data.name !== before.name) await assertNameFree(tx, data.name, scheduleId);
    await tx.workSchedule.update({
      where: { id: scheduleId },
      data: { ...data, weekendDays: days(data.weekendDays) },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "settings.change",
      entityType: "WorkSchedule",
      entityId: scheduleId,
      before: {
        name: before.name,
        startTime: before.startTime,
        endTime: before.endTime,
        graceMinutes: before.graceMinutes,
        weekendDays: before.weekendDays,
      },
      after: data,
    });
    return { scheduleId };
  });
  // new hours or weekend: this month's and last month's days that payroll has not approved are derived again
  const today = todayCairo();
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  await rederiveStored({ from: `${lastMonth}-01`, to: today, scheduleId: saved.scheduleId });
  return saved;
}
