import "server-only";
import { isLogged, toProblem } from "./problem";

type Handler<P> = (req: Request, ctx: { params: Promise<P> }) => Promise<Response>;

/**
 * Wraps a route handler: thrown DomainError / ZodError / Prisma errors become `{ ok:false, code, messageAr }`
 * with the right status. Handlers stay thin: getRouteCtx → zod parse → assertCan → service.
 */
export function route<P = Record<string, string>>(handler: Handler<P>): Handler<P> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (e) {
      const p = toProblem(e);
      if (isLogged(p)) console.error("[route]", req.method, new URL(req.url).pathname, e);
      return Response.json(p.body, { status: p.status });
    }
  };
}

export const ok = <T>(data: T, status = 200) => Response.json({ ok: true, data }, { status });
