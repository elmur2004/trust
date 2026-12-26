/** Registers queues, handlers and Cairo cron schedules on a started pg-boss instance. */
import type { PgBoss } from "pg-boss";
import { JOB_TZ, SCHEDULES, type JobName, type JobPayloads } from "@/lib/jobs/names";
import {
  attendanceAutoClose,
  attendanceChallengesPurge,
  attendanceMorningBoard,
  attendanceMorningReminder,
  attendancePingsSweep,
} from "./handlers/attendance";
import { backupVerify } from "./handlers/backup";
import { estimatesExpire } from "./handlers/estimates-expire";
import { heartbeat } from "./handlers/heartbeat";
import { notificationsPrune, notificationsPush } from "./handlers/notifications";
import { employeesDeactivateLeft, payrollLockWindow, payrollReminders } from "./handlers/payroll";
import { pdfRender } from "./handlers/pdf-render";
import { quotationsExpire } from "./handlers/quotations-expire";
import {
  financeLockSuggestions,
  mediaSelfieRetention,
  reportsMarkMissing,
  tasksGenerateRecurring,
} from "./handlers/tasks-reports";

export type Handler<N extends JobName> = (jobs: { id: string; data: JobPayloads[N] }[]) => Promise<void>;

/** Implemented handlers. Add one per job as its module lands (phase 5: attendance, phase 6: media, …). */
export const HANDLERS: { [N in JobName]?: Handler<N> } = {
  "system.heartbeat": heartbeat,
  "pdf.render": pdfRender,
  "estimates.expire": estimatesExpire,
  "quotations.expire": quotationsExpire,
  "attendance.pings.sweep": attendancePingsSweep,
  "attendance.auto-close": attendanceAutoClose,
  "attendance.morning-reminder": attendanceMorningReminder,
  "attendance.morning-board": attendanceMorningBoard,
  "attendance.challenges.purge": attendanceChallengesPurge,
  "reports.mark-missing": reportsMarkMissing,
  "tasks.generate-recurring": tasksGenerateRecurring,
  "media.selfie-retention": mediaSelfieRetention,
  "finance.lock-suggestions": financeLockSuggestions,
  "payroll.lock-window": payrollLockWindow,
  "payroll.reminders": payrollReminders,
  "employees.deactivate-left": employeesDeactivateLeft,
  "notifications.push": notificationsPush,
  "notifications.prune": notificationsPrune,
  "backup.verify": backupVerify,
};

export async function registerAll(boss: Pick<PgBoss, "createQueue" | "work" | "schedule">): Promise<JobName[]> {
  const names = Object.keys(HANDLERS) as JobName[];
  for (const name of names) {
    await boss.createQueue(name);
    await boss.work(name, HANDLERS[name] as Handler<typeof name>);
    const cron = SCHEDULES[name];
    if (cron) await boss.schedule(name, cron, {}, { tz: JOB_TZ });
  }
  return names;
}
