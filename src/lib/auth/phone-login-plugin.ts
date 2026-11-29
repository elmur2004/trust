/**
 * "Username or phone + password" (docs/modules/01-auth-roles.md). Better Auth's username plugin only looks up
 * `username`; this hook runs before `/sign-in/username` and swaps a phone-shaped identifier for that user's
 * username. Keeping one endpoint keeps Better Auth's password hashing timing and rate limit in one place.
 */
import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { normalizeEgyptPhone } from "./phone";

export const phoneLogin = () =>
  ({
    id: "trust-phone-login",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/sign-in/username",
          handler: createAuthMiddleware(async (ctx) => {
            const body = (ctx.body ?? {}) as Record<string, unknown>;
            const identifier = typeof body.username === "string" ? body.username : "";
            const phone = normalizeEgyptPhone(identifier);
            if (!phone) return;
            const user = await ctx.context.adapter.findOne<{ username: string | null }>({
              model: "user",
              where: [{ field: "phone", value: phone }],
            });
            // Unknown phone: pass the Latin-digit form on so the normal flow answers "invalid credentials".
            return { context: { body: { ...body, username: user?.username ?? phone } } };
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
