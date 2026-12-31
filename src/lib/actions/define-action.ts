import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { requireCtx, type SessionCtx } from "@/lib/auth/session";
import { isLogged, toProblem, type ProblemBody } from "@/lib/http/problem";

export type ActionResult<R> = { ok: true; data: R } | ProblemBody;

/**
 * Thin server-action wrapper: zod parse → session ctx → fn (which calls assertCan, then the service).
 * Errors come back as `{ ok:false, code, messageAr }` so forms can show `errors.<code>`.
 */
export function defineAction<S extends z.ZodType, R>(
  schema: S,
  fn: (ctx: SessionCtx, input: z.output<S>) => Promise<R>,
  opts: { allowPasswordChange?: boolean } = {},
): (raw: z.input<S>) => Promise<ActionResult<R>> {
  return async (raw) => {
    try {
      const input = schema.parse(raw);
      const ctx = await requireCtx({ allowPasswordChange: opts.allowPasswordChange });
      return { ok: true, data: await fn(ctx, input) };
    } catch (e) {
      unstable_rethrow(e);
      const p = toProblem(e);
      if (isLogged(p)) console.error("[action]", e);
      return p.body;
    }
  };
}
