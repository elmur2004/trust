/**
 * Better Auth server instance. Credentials only (username or phone + password); no self sign-up; accounts are
 * created by the office through src/modules/users. Only the HTTP paths in AUTH_HTTP_ALLOWLIST are exposed.
 */
import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { username } from "better-auth/plugins";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { COOKIE_PREFIX, PASSWORD_MIN, USERNAME_PATTERN } from "./constants";
import { phoneLogin } from "./phone-login-plugin";
import { SLIDING_SESSION_SEC, SLIDING_UPDATE_AGE_SEC } from "./session-policy";

/** Endpoints reachable over HTTP. Everything else (sign-up, admin, password reset by email…) is 404. */
export const AUTH_HTTP_ALLOWLIST = new Set(["/sign-in/username", "/sign-out", "/get-session"]);

const signInMax = Number(process.env.AUTH_SIGNIN_MAX ?? 10);

// Fail fast in a production runtime (not during `next build`, which imports route modules without secrets).
if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
  for (const k of ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "APP_URL", "DATABASE_URL"]) {
    if (!process.env[k]) throw new Error(`Missing required environment variable ${k}`);
  }
}

export const auth = betterAuth({
  appName: "TRUST",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [process.env.APP_URL ?? "http://localhost:3000"],
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: PASSWORD_MIN, maxPasswordLength: 128 },
  session: {
    // Global = the field policy (30-day sliding). Office staff are capped at 12 h in getCtx (session-policy.ts).
    expiresIn: SLIDING_SESSION_SEC,
    updateAge: SLIDING_UPDATE_AGE_SEC,
    // No cookie cache: every authoritative check reads the DB session, so a revoked session dies immediately.
    cookieCache: { enabled: false },
  },
  user: {
    additionalFields: {
      role: { type: "string", required: false, input: false, defaultValue: "SITE_ENGINEER" },
      phone: { type: "string", required: false, input: false },
      locale: { type: "string", required: false, input: false, defaultValue: "ar" },
      mustChangePassword: { type: "boolean", required: false, input: false, defaultValue: true },
      banned: { type: "boolean", required: false, input: false, defaultValue: false },
    },
  },
  rateLimit: {
    enabled: process.env.AUTH_RATE_LIMIT !== "off",
    storage: "memory",
    window: 60,
    max: 100,
    customRules: { "/sign-in/username": { window: 60, max: signInMax } },
  },
  advanced: { cookiePrefix: COOKIE_PREFIX },
  databaseHooks: {
    session: {
      create: {
        async before(session) {
          const user = await db.user.findUnique({
            where: { id: session.userId },
            select: { banned: true, banExpires: true },
          });
          const banActive = user?.banned && (!user.banExpires || user.banExpires.getTime() > Date.now());
          if (banActive) throw new APIError("FORBIDDEN", { message: "BANNED_USER", code: "BANNED_USER" });
        },
        async after(session) {
          await db.$transaction(async (tx) => {
            await tx.user.update({ where: { id: session.userId }, data: { lastLoginAt: new Date() } });
            await audit(tx, {
              actorId: session.userId,
              action: "auth.login",
              entityType: "User",
              entityId: session.userId,
              after: { userAgent: session.userAgent ?? null },
              ip: session.ipAddress ?? null,
            });
          });
        },
      },
    },
  },
  plugins: [
    username({
      minUsernameLength: 3,
      maxUsernameLength: 32,
      usernameValidator: (u) => USERNAME_PATTERN.test(u.toLowerCase()) || /^0\d{10}$/.test(u),
    }),
    phoneLogin(),
    nextCookies(), // must stay last
  ],
});

export type AuthSession = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;
