/**
 * Transaction-level helpers for accounts, shared by users/service.ts and prisma/seed.ts.
 * No `server-only` import so the seed (plain Node via tsx) can use it. Never call these from UI code.
 */
import { randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Tx } from "@/lib/db";
import type { Role } from "@/lib/auth/permissions";

/** Better Auth requires a unique email; office-created accounts without one get a non-routable address. */
export const syntheticEmail = (username: string) => `${username}@users.trust.invalid`;

const OTP_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o/1/l/i
/** Readable one-time password, e.g. "k7pm-3xqa-9fwd" (14 chars). Shown once to the admin. */
export function generateOneTimePassword(): string {
  const group = () => Array.from({ length: 4 }, () => OTP_ALPHABET[randomInt(OTP_ALPHABET.length)]).join("");
  return `${group()}-${group()}-${group()}`;
}

export const hashSecret = (password: string) => hashPassword(password);

export interface InsertUserInput {
  name: string;
  username: string;
  phone?: string | null;
  role: Role;
  email?: string | null;
  passwordHash: string;
  mustChangePassword: boolean;
  locale?: "ar" | "en";
}

/** Creates the user + Better Auth credential account (same shape as Better Auth's own createUser). */
export async function insertUser(tx: Tx, input: InsertUserInput): Promise<string> {
  const id = randomUUID();
  await tx.user.create({
    data: {
      id,
      name: input.name,
      email: input.email ?? syntheticEmail(input.username),
      emailVerified: false,
      username: input.username,
      displayUsername: input.username,
      phone: input.phone ?? null,
      role: input.role,
      locale: input.locale ?? "ar",
      mustChangePassword: input.mustChangePassword,
      accounts: {
        create: { id: randomUUID(), accountId: id, providerId: "credential", password: input.passwordHash },
      },
    },
  });
  return id;
}

/** Replaces the credential password (creates the credential account if missing). */
export async function setCredentialPassword(tx: Tx, userId: string, passwordHash: string): Promise<void> {
  const account = await tx.account.findFirst({ where: { userId, providerId: "credential" }, select: { id: true } });
  if (account) await tx.account.update({ where: { id: account.id }, data: { password: passwordHash } });
  else
    await tx.account.create({
      data: { id: randomUUID(), userId, accountId: userId, providerId: "credential", password: passwordHash },
    });
}

export async function revokeAllSessions(tx: Tx, userId: string): Promise<number> {
  const r = await tx.session.deleteMany({ where: { userId } });
  return r.count;
}
