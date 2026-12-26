/**
 * Notification groups (docs/modules/11 "Notifications"): every `Notification.type` belongs to one group, and the
 * user's preference is per group. Approvals and attendance (pings, the morning reminder) are mandatory: their
 * in-app row and push can't be turned off.
 */
import type { Role } from "@/lib/auth/permissions";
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
export const OPTIONAL_GROUPS = NOTIFICATION_GROUPS.filter((g) => !MANDATORY_GROUPS.includes(g));

/** What each role is ever sent, so preferences never list a group that can't reach that person. */
const ROLE_GROUPS: Record<Role, readonly NotificationGroup[]> = {
  OWNER: ["approvals", "attendance", "reports", "finance", "custody", "payroll", "chat", "other"],
  MANAGER: ["approvals", "attendance", "reports", "payroll", "chat", "other"],
  ACCOUNTANT: ["approvals", "finance", "custody", "payroll", "chat", "other"],
  SITE_ENGINEER: ["approvals", "attendance", "tasks", "reports", "custody", "payroll", "chat", "other"],
  STOREKEEPER: ["approvals", "attendance", "tasks", "payroll", "chat", "other"],
  DESIGNER: ["payroll", "other"],
  CLIENT: ["reports", "finance", "chat"],
};
export const groupsFor = (role: Role) => NOTIFICATION_GROUPS.filter((g) => ROLE_GROUPS[role].includes(g));

const PREFIX: [string, NotificationGroup][] = [
  ["approval", "approvals"],
  ["attendance", "attendance"],
  ["ping", "attendance"],
  ["morning", "attendance"],
  ["task", "tasks"],
  ["report", "reports"],
  ["photo", "reports"],
  ["media", "reports"],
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
