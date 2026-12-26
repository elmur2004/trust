import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { AuthCard } from "../auth-card";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "noAccess");

export default async function NoAccessPage() {
  const t = await getTranslations("auth.noAccess");
  return (
    <AuthCard title={t("title")} subtitle={t("body")}>
      <Link href="/" className={buttonVariants({ variant: "secondary", size: "lg", className: "w-full" })}>
        {t("back")}
      </Link>
    </AuthCard>
  );
}
