/**
 * Next 16 proxy (formerly middleware). Optimistic only: it checks that a session cookie exists and forwards the
 * requested path to layouts. Roles, scope and password-change are decided by layouts/actions from the DB session.
 */
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_PREFIX } from "@/lib/auth/constants";
import { decideRoute } from "@/lib/auth/routing";

const PATH_HEADER = "x-trust-path";

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = !!getSessionCookie(req, { cookiePrefix: COOKIE_PREFIX });
  const d = decideRoute({ pathname, search, hasSession });
  if (d.kind === "redirect") return NextResponse.redirect(new URL(d.to, req.url));

  const headers = new Headers(req.headers);
  headers.set(PATH_HEADER, pathname + search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/((?!api/|_next/static/|_next/image|brand/|fonts/|manifest\.webmanifest|sw\.js|favicon\.ico|robots\.txt).*)",
  ],
};
