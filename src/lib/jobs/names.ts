/**
 * Job names and schedules (docs/01-architecture.md → "Jobs (worker)"). Cron runs in Africa/Cairo.
 * Handlers are registered in src/worker/registry.ts as their modules land.
 */
export const JOBS = {
  systemHeartbeat: "system.heartbeat",
  attendanceMorningReminder: "attendance.morning-reminder",
  attendanceMorningBoard: "attendance.morning-board",
  attendanceRandomPingsPlan: "attendance.random-pings.plan",
  attendanceAutoClose: "attendance.auto-close",
  attendancePingsSweep: "attendance.pings.sweep",
  attendanceChallengesPurge: "attendance.challenges.purge",
  reportsMarkMissing: "reports.mark-missing",
  tasksGenerateRecurring: "tasks.generate-recurring",
  mediaSelfieRetention: "media.selfie-retention",
  financeLockSuggestions: "finance.lock-suggestions",
  mediaProcess: "media.process",
  pdfRender: "pdf.render",
  zipBuild: "zip.build",
  payrollCompute: "payroll.compute",
  payrollLockWindow: "payroll.lock-window",
  payrollReminders: "payroll.reminders",
  employeesDeactivateLeft: "employees.deactivate-left",
  notificationsPush: "notifications.push",
  notificationsPrune: "notifications.prune",
  backupVerify: "backup.verify",
  estimatesExpire: "estimates.expire",
  quotationsExpire: "quotations.expire",
} as const;

export type JobName = (typeof JOBS)[keyof typeof JOBS];

export const JOB_TZ = "Africa/Cairo";

/** Cron schedules (Cairo wall clock). */
export const SCHEDULES: Partial<Record<JobName, string>> = {
  "system.heartbeat": "* * * * *",
  // every 5 minutes: each decides by the morning window in Settings and acts once a day (attendance/jobs.ts)
  "attendance.morning-reminder": "*/5 * * * *",
  "attendance.morning-board": "*/5 * * * *",
  "attendance.auto-close": "59 23 * * *",
  "attendance.pings.sweep": "* * * * *",
  "attendance.challenges.purge": "15 3 * * *",
  "reports.mark-missing": "0 2 * * *",
  "tasks.generate-recurring": "30 0 * * *",
  "media.selfie-retention": "45 3 * * *",
  "finance.lock-suggestions": "30 2 * * *",
  "backup.verify": "0 9 * * *",
  "estimates.expire": "0 1 * * *",
  "quotations.expire": "5 1 * * *",
  "payroll.lock-window": "*/15 * * * *",
  "payroll.reminders": "0 9 * * *",
  "employees.deactivate-left": "10 0 * * *",
  "notifications.push": "* * * * *",
  "notifications.prune": "30 3 * * *",
};

/** Payload per job. Keep payloads small and id-based; handlers load fresh data. */
export interface JobPayloads {
  "system.heartbeat": Record<string, never>;
  "attendance.morning-reminder": Record<string, never>;
  "attendance.morning-board": Record<string, never>;
  "attendance.random-pings.plan": { sessionId: string };
  "attendance.auto-close": Record<string, never>;
  "attendance.pings.sweep": Record<string, never>;
  "attendance.challenges.purge": Record<string, never>;
  "reports.mark-missing": Record<string, never>;
  "tasks.generate-recurring": Record<string, never>;
  "media.selfie-retention": Record<string, never>;
  "finance.lock-suggestions": { projectId?: string };
  "media.process": { mediaId: string };
  "pdf.render": { kind: string; id: string; variant?: string; requestedById?: string };
  "zip.build": { requestId: string };
  "payroll.compute": { runId: string };
  "payroll.lock-window": Record<string, never>;
  "payroll.reminders": Record<string, never>;
  "employees.deactivate-left": Record<string, never>;
  "notifications.push": Record<string, never>;
  "notifications.prune": Record<string, never>;
  "backup.verify": Record<string, never>;
  "estimates.expire": Record<string, never>;
  "quotations.expire": Record<string, never>;
}
