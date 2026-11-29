import { toNextJsHandler } from "better-auth/next-js";
import { auth, AUTH_HTTP_ALLOWLIST } from "@/lib/auth/auth";

const handlers = toNextJsHandler(auth);

/** Only allow-listed Better Auth endpoints are public; admin/sign-up/etc. answer 404. */
const guard =
  (h: (req: Request) => Promise<Response>) =>
  (req: Request): Promise<Response> | Response => {
    const path = new URL(req.url).pathname.replace(/^\/api\/auth/, "");
    if (!AUTH_HTTP_ALLOWLIST.has(path)) return Response.json({ ok: false, code: "NOT_FOUND" }, { status: 404 });
    return h(req);
  };

export const GET = guard(handlers.GET);
export const POST = guard(handlers.POST);
