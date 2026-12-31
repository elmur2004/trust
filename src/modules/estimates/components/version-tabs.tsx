"use client";
import { useTranslations } from "next-intl";
import { SubNav } from "@/components/trust/sub-nav";

/** The pages of one estimate version. A template has no client, so only its lines and its rooms. */
export function VersionTabs({
  estimateId,
  versionNo,
  versions,
  isTemplate,
}: {
  estimateId: string;
  versionNo: number;
  /** How many versions the estimate has: one version has nothing to be compared with. */
  versions: number;
  isTemplate: boolean;
}) {
  const t = useTranslations("estimates.tabs");
  const base = `/estimates/${estimateId}/v/${versionNo}`;
  return (
    <SubNav
      label={t("label")}
      items={[
        { href: base, label: t("lines") },
        { href: `${base}/takeoff`, label: t("takeoff") },
        ...(isTemplate ? [] : [{ href: `${base}/purchases`, label: t("purchases") }]),
        ...(isTemplate || versions < 2 ? [] : [{ href: `${base}/compare`, label: t("compare") }]),
      ]}
    />
  );
}
