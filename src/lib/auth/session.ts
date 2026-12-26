/**
 * Request context. `getCtx()` is the authoritative check: it reads the session from the DB (cookie cache off),
 * enforces the per-role session policy, and loads project memberships for scoped roles.
 */
import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { Forbidden, PasswordChangeRequired, Unauthorized } from "@/lib/errors";
import { auth } from "./auth";
import { can, isRole, isScoped, type Action, type Ctx, type Resource, type Role } from "./permissions";
import { decideRoute, homeFor, loginUrl, type Shell } from "./routing";
import { isExpiredByPolicy } from "./session-policy";

export interface SessionCtx extends Ctx {
  sessionId: string;
  username: string | null;
  mustChangePassword: boolean;
}

/** Header set by src/proxy.ts so layouts know the requested path (for `?next=`). */
export const PATH_HEADER = "x-trust-path";

export function buildCtx(input: {
  user: { id: string; name: string; role: Role; locale: string; username: string | null; mustChangePassword: boolean };
  sessionId: string;
  projectIds?: string[];
  employeeId?: string | null;
  clientId?: string | null;
}): SessionCtx {
  const { user } = input;
  return {
    userId: user.id,
    role: user.role,
    name: user.name,
    username: user.username,
    locale: user.locale === "en" ? "en" : "ar",
    sessionId: input.sessionId,
    mustChangePassword: user.mustChangePassword,
    employeeId: input.employeeId ?? undefined,
    clientId: input.clientId ?? undefined,
    projectIds: isScoped(user.role) ? (input.projectIds ?? []) : undefined,
  };
}

export const getCtx = cache(async (): Promise<SessionCtx | null> => {
  const s = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  if (!s) return null;
  const role = s.user.role;
  if (!isRole(role) || s.user.banned) return null;

  if (isExpiredByPolicy(role, new Date(s.session.createdAt))) {
    await db.session.deleteMany({ where: { id: s.session.id } });
    return null;
  }

  const [employee, client] = await Promise.all([
    db.employee.findUnique({ where: { userId: s.user.id }, select: { id: true } }),
    role === "CLIENT" ? db.client.findUnique({ where: { portalUserId: s.user.id }, select: { id: true } }) : null,
  ]);
  // Same rule as scopedProjectWhere: a client only gets memberships on projects their Client owns.
  const memberships = isScoped(role)
    ? await db.projectMember.findMany({
        where: {
          userId: s.user.id,
          // a cancelled project was made by mistake: it leaves the engineer's phone and the client's portal
          project: {
            status: { not: "CANCELLED" },
            ...(role === "CLIENT" ? { clientId: client?.id ?? "__no_client__" } : {}),
          },
        },
        select: { projectId: true },
      })
    : [];

  return buildCtx({
    user: {
      id: s.user.id,
      name: s.user.name,
      role,
      locale: s.user.locale ?? "ar",
      username: (s.user as { username?: string | null }).username ?? null,
      mustChangePassword: s.user.mustChangePassword ?? false,
    },
    sessionId: s.session.id,
    projectIds: memberships.map((m) => m.projectId),
    employeeId: employee?.id,
    clientId: client?.id,
  });
});

/** For server actions and route handlers: 401 without a session, 403 while a password change is pending. */
export async function requireCtx(opts: { allowPasswordChange?: boolean } = {}): Promise<SessionCtx> {
  const ctx = await getCtx();
  if (!ctx) throw Unauthorized();
  if (ctx.mustChangePassword && !opts.allowPasswordChange) throw PasswordChangeRequired();
  return ctx;
}

/**
 * Portal pages and portal repos: CLIENT only. Phase 7 adds the active PortalLock check here (pages render the
 * locked screen, APIs answer 423) so it runs on every request, not only in the layout (layouts are not re-run on
 * client-side navigation).
 */
export async function requirePortalCtx(): Promise<SessionCtx> {
  const ctx = await requireCtx();
  if (ctx.role !== "CLIENT") throw Forbidden();
  return ctx;
}

/** For pages: like requireCtx + assertCan, but sends a signed-in user without the permission to /no-access. */
export async function requirePermission(action: Action, resource?: Resource): Promise<SessionCtx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (ctx.mustChangePassword) redirect("/change-password");
  if (!can(ctx, action, resource)) redirect("/no-access");
  return ctx;
}

/** For shell layouts: redirects to login / change-password / the role's home. */
export async function requireShell(shell: Shell): Promise<SessionCtx> {
  const h = await headers();
  const path = h.get(PATH_HEADER) ?? `/${shell === "staff" ? "dashboard" : shell}`;
  const ctx = await getCtx();
  if (!ctx) redirect(loginUrl(path));
  const pathname = path.split("?")[0] ?? path;
  const d = decideRoute({
    pathname,
    hasSession: true,
    role: ctx.role,
    mustChangePassword: ctx.mustChangePassword,
  });
  if (d.kind === "redirect") redirect(d.to);
  // A layout of shell X must never render for a role that does not belong there (paths outside the prefixes).
  if (shell === "staff" && !["OWNER", "MANAGER", "ACCOUNTANT", "STOREKEEPER"].includes(ctx.role))
    redirect(homeFor(ctx.role));
  if (shell === "field" && !["SITE_ENGINEER", "STOREKEEPER", "DESIGNER"].includes(ctx.role))
    redirect(homeFor(ctx.role));
  if (shell === "portal" && ctx.role !== "CLIENT") redirect(homeFor(ctx.role));
  return ctx;
}
