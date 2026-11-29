/**
 * Notification groups (docs/modules/11 "Notifications"): every `Notification.type` belongs to one group, and the
 * user's preference is per group. Approvals and attendance (pings, the morning reminder) are mandatory: their
 * in-app row and push can't be turned off.
 */
import { safeNext } from "@/lib/auth/routing";

export const NOTIFICATION_GROUPS = [
  "approvals",
  "attendance",
  "tasks",
  "reports",
  "finance",
  "custody",
  "payroll",
  "chat",
  "other",
] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
export const MANDATORY_GROUPS: readonly NotificationGroup[] = ["approvals", "attendance"];

const PREFIX: [string, NotificationGroup][] = [
  ["approval", "approvals"],
  ["attendance", "attendance"],
  ["ping", "attendance"],
  ["morning", "attendance"],
  ["task", "tasks"],
  ["report", "reports"],
  ["photo", "reports"],
  ["payment", "finance"],
  ["invoice", "finance"],
  ["lock", "finance"],
  ["portal", "finance"],
  ["custody", "custody"],
  ["payroll", "payroll"],
  ["salary", "payroll"],
  ["overtime", "payroll"],
  ["employee", "payroll"],
  ["chat", "chat"],
];

export function groupOf(type: string): NotificationGroup {
  const head = type.split(".")[0] ?? "";
  return PREFIX.find(([p]) => head === p || head.startsWith(p))?.[1] ?? "other";
}

export const isMandatory = (g: NotificationGroup) => MANDATORY_GROUPS.includes(g);

/**
 * A notification URL is opened only when it is a relative path of this app (never another origin): the same check
 * as the sign-in `next` (backslashes, control characters and dot-segment tricks are refused).
 */
export const safeNotificationUrl = (url: string | null | undefined) => safeNext(url);
