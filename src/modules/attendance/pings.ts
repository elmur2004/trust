/**
 * Random location pings (phase 5 Q8/Q9). The database is the queue: pings are planned at check-in as SCHEDULED
 * rows; the worker's minute sweep sends the due ones and closes the overdue ones with conditional updates (no
 * double send, no double close). A missed or failed ping raises an exception — it never touches payroll.
 */
import "server-only";
import { createHash } from "node:crypto";
import { db, type Tx } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { asDbDate, cairoTimeToUtc } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";
import { employeeOfUser, raiseForDay } from "./core";
import { planPings } from "./rules";

/** Deterministic quota in [min, max] per user per day (so a second session does not reset the dice). */
export function dailyQuota(userId: string, workDate: string, min: number, max: number) {
  const h = createHash("sha256").update(`${userId}:${workDate}`).digest();
  return min + (h[0]! % (Math.max(0, max - min) + 1));
}

/** Seeded random in [0, 1) from a string (reproducible plans per session). */
function seeded(seed: string) {
  let x = createHash("sha256").update(seed).digest().readUInt32BE(0) || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 1_000_000) / 1_000_000;
  };
}

/** Plans the remaining pings of today's quota inside the session (until the schedule end). */
export async function planPingsForSession(tx: Tx, sessionId: string) {
  const s = await tx.attendanceSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { id: true, userId: true, checkInAt: true, workDate: true },
  });
  const workDate = s.workDate.toISOString().slice(0, 10);
  const set = await getSettings(tx, ["attendance.pingsPerDay"]);
  const range = set["attendance.pingsPerDay"] as { min: number; max: number };
  const emp = await employeeOfUser(tx, s.userId);
  const end = cairoTimeToUtc(workDate, emp?.schedule?.endTime ?? "17:00");
  const already = await tx.locationPing.count({
    where: { session: { userId: s.userId, workDate: asDbDate(workDate) }, status: { notIn: ["CANCELLED", "SKIPPED"] } },
  });
  const remaining = dailyQuota(s.userId, workDate, range.min, range.max) - already;
  const times = planPings(s.checkInAt.getTime(), end.getTime(), remaining, seeded(sessionId));
  if (times.length)
    await tx.locationPing.createMany({ data: times.map((t) => ({ sessionId, scheduledAt: new Date(t) })) });
  return times.length;
}

/** Upload grace after the late deadline: an answer received in time must not lose to the sweeper. */
export const EXPIRY_GRACE_MS = 3 * 60_000;

async function pushDisabled(tx: Tx, pingId: string, userId: string, projectId: string, workDate: string) {
  const emp = await employeeOfUser(tx, userId);
  if (!emp) return;
  await raiseForDay(tx, {
    employeeId: emp.id,
    workDate,
    kind: "PUSH_DISABLED",
    dedupeKey: `PUSH_DISABLED:${emp.id}:${workDate}`,
    severity: 1,
    projectId,
    sourceType: "LocationPing",
    sourceId: pingId,
  });
}

/**
 * Sends one due ping, claimed with FOR UPDATE SKIP LOCKED (no double send): no open session → CANCELLED; nobody
 * received the push (no subscription, or every one failed) → SKIPPED + PUSH_DISABLED; else SENT with its windows.
 */
export async function sendPing(pingId: string, sentAtOverride?: Date) {
  const set = await getSettings(db, ["attendance.pingOkMin", "attendance.pingLateMin"]);
  return db.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "LocationPing" WHERE "id" = ${pingId} AND "status" = 'SCHEDULED' FOR UPDATE SKIP LOCKED`;
      if (!rows[0]) return "noop" as const;
      const p = await tx.locationPing.findUniqueOrThrow({
        where: { id: pingId },
        select: {
          session: {
            select: {
              userId: true,
              projectId: true,
              checkOutAt: true,
              workDate: true,
              project: { select: { name: true } },
            },
          },
        },
      });
      const workDate = p.session.workDate.toISOString().slice(0, 10);
      if (p.session.checkOutAt) {
        await tx.locationPing.update({ where: { id: pingId }, data: { status: "CANCELLED" } });
        return "CANCELLED" as const;
      }
      const delivered = await sendPush(p.session.userId, {
        title: "أكد مكانك",
        body: `${p.session.project.name} — عندك ${Number(set["attendance.pingOkMin"])} دقايق`,
        url: `/field/ping/${pingId}`,
        tag: `ping:${pingId}`,
        requireInteraction: true,
      });
      if (delivered === 0) {
        await tx.locationPing.update({ where: { id: pingId }, data: { status: "SKIPPED" } });
        await pushDisabled(tx, pingId, p.session.userId, p.session.projectId, workDate);
        return "SKIPPED" as const;
      }
      // the answer windows start once the push left (tests pass an earlier time to simulate an old ping)
      const base = sentAtOverride ?? new Date();
      await tx.locationPing.update({
        where: { id: pingId },
        data: {
          status: "SENT",
          sentAt: base,
          okUntil: new Date(base.getTime() + Number(set["attendance.pingOkMin"]) * 60_000),
          lateUntil: new Date(base.getTime() + Number(set["attendance.pingLateMin"]) * 60_000),
        },
      });
      return "SENT" as const;
    },
    { timeout: 30_000 },
  );
}

/** Closes a ping whose late deadline (+ grace) passed: MISSED (no attempt) or FAILED (attempts, none passed). */
export async function expirePing(pingId: string, now = new Date()) {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; lateUntil: Date | null }[]>`
      SELECT "status"::text AS "status", "lateUntil" FROM "LocationPing" WHERE "id" = ${pingId} FOR UPDATE`;
    const head = rows[0];
    if (
      !head ||
      head.status !== "SENT" ||
      !head.lateUntil ||
      head.lateUntil.getTime() + EXPIRY_GRACE_MS > now.getTime()
    )
      return "noop" as const;
    const p = await tx.locationPing.findUniqueOrThrow({
      where: { id: pingId },
      select: {
        session: { select: { userId: true, projectId: true, workDate: true, checkOutAt: true } },
        _count: { select: { attempts: true } },
      },
    });
    // the session closed at the site before the deadline: nothing to hold against anyone
    if (p.session.checkOutAt && p.session.checkOutAt <= head.lateUntil) {
      await tx.locationPing.update({ where: { id: pingId }, data: { status: "CANCELLED" } });
      return "CANCELLED" as const;
    }
    const status = p._count.attempts > 0 ? "FAILED" : "MISSED";
    await tx.locationPing.update({ where: { id: pingId }, data: { status } });
    const emp = await employeeOfUser(tx, p.session.userId);
    const workDate = p.session.workDate.toISOString().slice(0, 10);
    if (emp) {
      await raiseForDay(tx, {
        employeeId: emp.id,
        workDate,
        kind: "PING_MISSED",
        dedupeKey: `PING_MISSED:${pingId}`,
        severity: 2,
        projectId: p.session.projectId,
        sourceType: "LocationPing",
        sourceId: pingId,
        detail: { status, attempts: p._count.attempts },
      });
    }
    return status;
  });
}

/** Worker minute sweep: send what is due, close what is overdue. */
export async function sweepPings(now = new Date()) {
  const due = await db.locationPing.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: now } },
    select: { id: true },
    take: 200,
  });
  const overdue = await db.locationPing.findMany({
    where: { status: "SENT", lateUntil: { lt: new Date(now.getTime() - EXPIRY_GRACE_MS) } },
    select: { id: true },
    take: 200,
  });
  let sent = 0;
  let closed = 0;
  for (const p of due) if ((await sendPing(p.id)) === "SENT") sent += 1;
  for (const p of overdue) if ((await expirePing(p.id, now)) !== "noop") closed += 1;
  return { sent, closed };
}
