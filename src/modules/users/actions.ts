"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { defineAction } from "@/lib/actions/define-action";
import { LOCALE_COOKIE } from "@/lib/auth/constants";
import { getCtx } from "@/lib/auth/session";
import {
  changePasswordInput,
  changeRoleInput,
  createUserInput,
  setActiveInput,
  setLocaleInput,
  userIdInput,
} from "./schema";
import * as users from "./service";

const USERS_PATH = "/settings/users";

export const createUserAction = defineAction(createUserInput, async (ctx, input) => {
  const r = await users.createUser(ctx, input);
  revalidatePath(USERS_PATH);
  return r;
});

export const changeRoleAction = defineAction(changeRoleInput, async (ctx, input) => {
  const r = await users.changeRole(ctx, input);
  revalidatePath(USERS_PATH);
  return r;
});

export const resetPasswordAction = defineAction(userIdInput, async (ctx, input) => {
  const r = await users.resetPassword(ctx, input);
  revalidatePath(USERS_PATH);
  return r;
});

export const revokeSessionsAction = defineAction(userIdInput, async (ctx, input) => {
  const r = await users.revokeSessions(ctx, input);
  revalidatePath(USERS_PATH);
  return r;
});

export const setActiveAction = defineAction(setActiveInput, async (ctx, input) => {
  await users.setActive(ctx, input);
  revalidatePath(USERS_PATH);
  return null;
});

export const changePasswordAction = defineAction(
  changePasswordInput,
  async (ctx, input) => {
    await users.changeOwnPassword(ctx, input);
    return null;
  },
  { allowPasswordChange: true },
);

/** Works signed out too (login page): the cookie drives next-intl; signed-in users also persist it. */
export async function setLocaleAction(raw: { locale: "ar" | "en" }): Promise<{ ok: true }> {
  const { locale } = setLocaleInput.parse(raw);
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  const ctx = await getCtx();
  if (ctx) await users.setOwnLocale(ctx, locale);
  return { ok: true };
}
