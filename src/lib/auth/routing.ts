/**
 * Pure routing decisions shared by src/proxy.ts (optimistic, cookie-only) and the shell layouts (authoritative).
 * Shells: staff desktop `(staff)`, field PWA `/field`, client portal `/portal` (docs/03-screens.md).
 */
import type { Role } from "./permissions";

export type Shell = "staff" | "field" | "portal";
export type PathKind = Shell | "auth" | "api" | "public";

export const STAFF_PREFIXES = [
  "/dashboard",
  "/approvals",
  "/clients",
  "/visits",
  "/quotations",
  "/estimates",
  "/catalog",
  "/projects",
  "/inventory",
  "/attendance",
  "/tasks",
  "/reports",
  "/payroll",
  "/custody",
  "/finance",
  "/hr",
  "/settings",
  "/audit",
  "/notifications",
] as const;

const AUTH_PATHS = ["/login", "/change-password", "/no-access"] as const;

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(prefix + "/");

export function shellOf(pathname: string): PathKind {
  if (pathname.startsWith("/api/")) return "api";
  if (AUTH_PATHS.some((p) => under(pathname, p))) return "auth";
  if (under(pathname, "/field")) return "field";
  if (under(pathname, "/portal")) return "portal";
  if (STAFF_PREFIXES.some((p) => under(pathname, p))) return "staff";
  return "public";
}

/** Landing page per role (decision 2026-11-28: STOREKEEPER and DESIGNER use the field app). */
export function homeFor(role: Role): string {
  switch (role) {
    case "OWNER":
    case "MANAGER":
    case "ACCOUNTANT":
      return "/dashboard";
    case "SITE_ENGINEER":
    case "STOREKEEPER":
    case "DESIGNER":
      return "/field";
    case "CLIENT":
      return "/portal";
  }
}

/** Staff paths a field-shell STOREKEEPER may open (store oversight across sites). */
const STOREKEEPER_STAFF_PATHS = ["/inventory"] as const;

export function canOpenPath(role: Role, pathname: string): boolean {
  const kind = shellOf(pathname);
  if (kind === "api" || kind === "auth" || kind === "public") return true;
  switch (role) {
    case "OWNER":
    case "MANAGER":
    case "ACCOUNTANT":
      return kind === "staff";
    case "SITE_ENGINEER":
    case "DESIGNER":
      return kind === "field";
    case "STOREKEEPER":
      return (
        kind === "field" ||
        (kind === "staff" &&
          STOREKEEPER_STAFF_PATHS.some((p) => under(pathname, p)))
      );
    case "CLIENT":
      return kind === "portal";
  }
}

/** Accept only same-origin relative paths for `?next=` (no `//host`, no backslashes, no schemes). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  if (
    !next.startsWith("/") ||
    next.startsWith("//") ||
    next.includes("\\") ||
    /[\r\n\t]/.test(next)
  )
    return null;
  try {
    const u = new URL(next, "http://x.invalid");
    if (u.origin !== "http://x.invalid") return null;
    // Check the normalised output too: dot segments can turn "/.//evil.com" into "//evil.com".
    const out = u.pathname + u.search;
    if (out.startsWith("//") || out.startsWith("/\\") || shellOf(u.pathname) === "api") return null;
    return out;
  } catch {
    return null;
  }
}

export const loginUrl = (pathWithSearch: string) => {
  const next = safeNext(pathWithSearch);
  return next && next !== "/"
    ? `/login?next=${encodeURIComponent(next)}`
    : "/login";
};

export type RouteDecision = { kind: "next" } | { kind: "redirect"; to: string };

export interface RouteInput {
  pathname: string;
  search?: string;
  hasSession: boolean;
  /** Only known in layouts (DB session). The proxy passes undefined. */
  role?: Role;
  mustChangePassword?: boolean;
}

export function decideRoute(i: RouteInput): RouteDecision {
  const kind = shellOf(i.pathname);
  if (kind === "api" || kind === "public" || kind === "auth")
    return { kind: "next" };
  if (!i.hasSession)
    return { kind: "redirect", to: loginUrl(i.pathname + (i.search ?? "")) };
  if (!i.role) return { kind: "next" }; // proxy: let the layout decide with the real session
  if (i.mustChangePassword) return { kind: "redirect", to: "/change-password" };
  if (!canOpenPath(i.role, i.pathname))
    return { kind: "redirect", to: homeFor(i.role) };
  return { kind: "next" };
}
