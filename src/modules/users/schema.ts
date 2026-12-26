import { z } from "zod";
import { USERNAME_PATTERN, PASSWORD_MIN } from "@/lib/auth/constants";
import { ROLES } from "@/lib/auth/permissions";
import { normalizeEgyptPhone } from "@/lib/auth/phone";

export const zRole = z.enum(ROLES);

export const zUsername = z.string().trim().toLowerCase().regex(USERNAME_PATTERN, { message: "INVALID_USERNAME" });

export const zPhone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const p = normalizeEgyptPhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "INVALID_PHONE" });
    return p;
  });

const zReason = z.string().trim().min(3).max(500);

const zId = z.string().min(1).max(64);

export const createUserInput = z
  .object({
    name: z.string().trim().min(2).max(80),
    username: zUsername,
    phone: zPhone.optional(),
    role: zRole,
    clientId: zId.optional(),
  })
  .refine((v) => v.role !== "CLIENT" || !!v.clientId, { message: "CLIENT_REQUIRED", path: ["clientId"] })
  .refine((v) => v.role === "CLIENT" || !v.clientId, { message: "VALIDATION", path: ["clientId"] });
export type CreateUserInput = z.output<typeof createUserInput>;

export const updateUserInput = z.object({
  userId: zId,
  name: z.string().trim().min(2).max(80),
  username: zUsername,
  phone: zPhone,
});
export type UpdateUserInput = z.output<typeof updateUserInput>;

export const clientSearchInput = z.object({ q: z.string().max(100) });

export const changeRoleInput = z.object({ userId: zId, role: zRole, reason: zReason });
export type ChangeRoleInput = z.output<typeof changeRoleInput>;

export const userIdInput = z.object({ userId: zId });

export const setActiveInput = z.object({ userId: zId, active: z.boolean(), reason: zReason });
export type SetActiveInput = z.output<typeof setActiveInput>;

export const changePasswordInput = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(PASSWORD_MIN).max(128),
  })
  .refine((v) => v.currentPassword !== v.newPassword, { message: "SAME_PASSWORD", path: ["newPassword"] });
export type ChangePasswordInput = z.output<typeof changePasswordInput>;

export const setLocaleInput = z.object({ locale: z.enum(["ar", "en"]) });
