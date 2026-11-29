import { getTranslations } from "next-intl/server";
import { SubNav } from "@/components/trust/sub-nav";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";

const TABS = [
  "items",
  "materials",
  "labor",
  "contractors",
  "suppliers",
  "categories",
  "units",
  "regions",
  "import",
] as const;

export default async function CatalogLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePermission("catalog.view");
  const t = await getTranslations("catalog");
  const tabs = TABS.filter((k) => k !== "import" || can(ctx, "catalog.edit"));
  return (
    <>
      <SubNav label={t("title")} items={tabs.map((k) => ({ href: `/catalog/${k}`, label: t(`tabs.${k}`) }))} />
      {children}
    </>
  );
}
