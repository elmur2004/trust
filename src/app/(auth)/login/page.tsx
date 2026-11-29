import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCtx } from "@/lib/auth/session";
import { homeFor, safeNext } from "@/lib/auth/routing";
import { AuthCard } from "../auth-card";
import { LoginForm } from "./login-form";

export const metadata = { title: "تسجيل الدخول" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const ctx = await getCtx();
  if (ctx) redirect(ctx.mustChangePassword ? "/change-password" : (next ?? homeFor(ctx.role)));

  const t = await getTranslations("auth");
  return (
    <AuthCard title={t("title")} subtitle={t("subtitle")}>
      <LoginForm next={next} />
    </AuthCard>
  );
}
