/**
 * Session lengths per role (docs/modules/01-auth-roles.md "Sessions" + decision 2026-11-28):
 * - field roles and clients: 30-day sliding (Better Auth's global expiresIn/updateAge) — no daily login on site;
 * - office staff: 12 h absolute from sign-in, enforced in getCtx (Better Auth has one global policy).
 */
import type { Role } from "./permissions";

export const DAY_SEC = 24 * 60 * 60;
export const SLIDING_SESSION_SEC = 30 * DAY_SEC;
export const SLIDING_UPDATE_AGE_SEC = DAY_SEC;
export const STAFF_SESSION_SEC = 12 * 60 * 60;

const ABSOLUTE_ROLES: readonly Role[] = [
  "OWNER",
  "MANAGER",
  "ACCOUNTANT",
  "DESIGNER",
];

export interface SessionPolicy {
  maxAgeSec: number;
  sliding: boolean;
}

export function sessionPolicyFor(role: Role): SessionPolicy {
  return ABSOLUTE_ROLES.includes(role)
    ? { maxAgeSec: STAFF_SESSION_SEC, sliding: false }
    : { maxAgeSec: SLIDING_SESSION_SEC, sliding: true };
}

/** True when an absolute-policy session is older than its cap (sliding sessions expire through Better Auth). */
export function isExpiredByPolicy(
  role: Role,
  createdAt: Date,
  now: Date = new Date(),
): boolean {
  const p = sessionPolicyFor(role);
  if (p.sliding) return false;
  return now.getTime() - createdAt.getTime() > p.maxAgeSec * 1000;
}
