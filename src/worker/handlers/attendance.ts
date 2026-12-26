import { db } from "@/lib/db";
import { autoCloseDay, morningBoard, morningReminder } from "@/modules/attendance/jobs";
import { sweepPings } from "@/modules/attendance/pings";
import type { Handler } from "../registry";

/** attendance.pings.sweep (every minute): send due pings, close overdue ones (DB rows are the queue). */
export const attendancePingsSweep: Handler<"attendance.pings.sweep"> = async () => {
  const r = await sweepPings();
  if (r.sent || r.closed) console.log(`[attendance.pings.sweep] sent ${r.sent}, closed ${r.closed}`);
};

/** attendance.auto-close (23:59 Cairo): forgotten sessions → NO_CHECKOUT; field days finalised (absences). */
export const attendanceAutoClose: Handler<"attendance.auto-close"> = async () => {
  const r = await autoCloseDay();
  console.log(`[attendance.auto-close] closed ${r.closed}, days ${r.days}`);
};

/** attendance.morning-reminder (before the window opens): push to engineers of sites without a status. */
export const attendanceMorningReminder: Handler<"attendance.morning-reminder"> = async () => {
  await morningReminder();
};

/** attendance.morning-board (after the window closes): silent sites → exceptions; managers notified. */
export const attendanceMorningBoard: Handler<"attendance.morning-board"> = async () => {
  await morningBoard();
};

/** attendance.challenges.purge (03:15): challenges older than 30 days (GeofenceCheck keeps the nonce). */
export const attendanceChallengesPurge: Handler<"attendance.challenges.purge"> = async () => {
  const r = await db.attendanceChallenge.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - 30 * 86_400_000) } },
  });
  if (r.count) console.log(`[attendance.challenges.purge] ${r.count}`);
};
