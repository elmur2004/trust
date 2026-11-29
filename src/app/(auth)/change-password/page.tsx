import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCtx } from "@/lib/auth/session";
import { homeFor } from "@/lib/auth/routing";
import { AuthCard } from "../auth-card";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = { title: "تغيير كلمة المرور" };

export default async function ChangePasswordPage() {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const t = await getTranslations("auth.changePassword");
  return (
    <AuthCard title={t("title")} subtitle={ctx.mustChangePassword ? t("subtitle") : undefined}>
      <ChangePasswordForm home={homeFor(ctx.role)} />
    </AuthCard>
  );
}
