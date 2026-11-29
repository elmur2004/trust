/** Project lifecycle (phase 4 Q5). Pure: transitions and what each status allows. */
export const PROJECT_STATUSES = ["PLANNED", "ACTIVE", "ON_HOLD", "HANDED_OVER", "CLOSED"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

const NEXT: Record<ProjectStatus, readonly ProjectStatus[]> = {
  PLANNED: ["ACTIVE"],
  ACTIVE: ["ON_HOLD", "HANDED_OVER"],
  ON_HOLD: ["ACTIVE", "HANDED_OVER"],
  HANDED_OVER: ["CLOSED"],
  CLOSED: [],
};

export const nextStatuses = (from: ProjectStatus): readonly ProjectStatus[] => NEXT[from];
export const canMove = (from: ProjectStatus, to: ProjectStatus) => NEXT[from].includes(to);

/** What blocks PLANNED → ACTIVE: a geofence and at least one site engineer. */
export function activationBlockers(p: { lat: unknown; lng: unknown; siteEngineers: number }): string[] {
  const out: string[] = [];
  if (p.lat === null || p.lat === undefined || p.lng === null || p.lng === undefined) out.push("GEOFENCE_REQUIRED");
  if (p.siteEngineers < 1) out.push("SITE_ENGINEER_REQUIRED");
  return out;
}

/** Client stage the project status drives (crm stage.ts PROJECT_DRIVEN). */
export const STAGE_FOR: Partial<Record<ProjectStatus, "EXECUTION" | "HANDOVER">> = {
  ACTIVE: "EXECUTION",
  HANDED_OVER: "HANDOVER",
};

/** Which project member roles a user role may hold. */
export const MEMBER_ROLES_FOR_USER: Record<string, readonly string[]> = {
  OWNER: ["MANAGER"],
  MANAGER: ["MANAGER"],
  ACCOUNTANT: ["ACCOUNTANT"],
  SITE_ENGINEER: ["SITE_ENGINEER"],
  STOREKEEPER: ["STOREKEEPER"],
  CLIENT: ["CLIENT"],
};
