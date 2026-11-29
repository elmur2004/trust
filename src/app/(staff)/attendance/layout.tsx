import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { SubNav } from "@/components/trust/sub-nav";
import { requirePermission } from "@/lib/auth/session";

export default async function AttendanceLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("attendance.view");
  const t = await getTranslations("attendance");
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <SubNav
        label={t("title")}
        items={[
          { href: "/attendance", label: t("tabs.board"), exact: true },
          { href: "/attendance/exceptions", label: t("tabs.exceptions") },
          { href: "/attendance/sheet", label: t("tabs.sheet") },
          { href: "/attendance/fingerprint", label: t("tabs.fingerprint") },
        ]}
      />
      {children}
    </>
  );
}
