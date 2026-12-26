import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCtx } from "@/lib/auth/session";
import { homeFor } from "@/lib/auth/routing";
import { titleFrom } from "@/lib/i18n/metadata";
import { AuthCard } from "../auth-card";
import { ChangePasswordForm } from "./change-password-form";

export const generateMetadata = titleFrom("auth.changePassword", "title");

export default async function ChangePasswordPage() {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const t = await getTranslations("auth.changePassword");
  return (
    <AuthCard title={t("title")} subtitle={ctx.mustChangePassword ? t("subtitle") : undefined}>
      <ChangePasswordForm home={homeFor(ctx.role)} canGoBack={!ctx.mustChangePassword} />
    </AuthCard>
  );
}
