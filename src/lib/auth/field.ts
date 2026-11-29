import "server-only";
import { Forbidden } from "@/lib/errors";
import { requireCtx, type SessionCtx } from "./session";

/** The versioned field API (/api/v1/field/*) serves the engineer PWA only (and the future Expo app). */
export const FIELD_ROLES = ["SITE_ENGINEER", "STOREKEEPER"] as const;

export async function requireFieldCtx(): Promise<SessionCtx> {
  const ctx = await requireCtx();
  if (!(FIELD_ROLES as readonly string[]).includes(ctx.role)) throw Forbidden();
  return ctx;
}
