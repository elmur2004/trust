import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { redirect } from "next/navigation";
import { numberingFormats } from "@/modules/settings/numbering";

export const generateMetadata = titleFrom("settings", "title");

/** Settings hub: company, estimates, attendance, finance and payroll keys, the calendar, users, services, units. */
export default async function SettingsPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "settings.manage") && !can(ctx, "settings.money")) redirect("/no-access");
  const t = await getTranslations("settings");
  const numbering = await numberingFormats(ctx);
  const links = [
    { href: "/settings/company", label: t("groups.company"), show: can(ctx, "settings.manage") },
    // both groups hold money keys (supervision %, pay-affecting attendance rules) the accountant edits
    {
      href: "/settings/estimates",
      label: t("groups.estimates"),
      show: can(ctx, "settings.manage") || can(ctx, "settings.money"),
    },
    {
      href: "/settings/attendance",
      label: t("groups.attendance"),
      show: can(ctx, "settings.manage") || can(ctx, "settings.money"),
    },
    {
      href: "/settings/finance",
      label: t("groups.finance"),
      show: can(ctx, "settings.money") || can(ctx, "settings.manage"),
    },
    { href: "/settings/stores", label: t("groups.stores"), show: can(ctx, "settings.manage") },
    { href: "/settings/media", label: t("groups.media"), show: can(ctx, "settings.manage") },
    { href: "/settings/notifications", label: t("groups.notificationDefaults"), show: can(ctx, "settings.manage") },
    { href: "/settings/calendar", label: t("groups.calendar"), show: can(ctx, "settings.manage") },
    { href: "/payroll/policy", label: t("groups.payrollPolicy"), show: can(ctx, "payroll.view") },
    { href: "/notifications", label: t("groups.notifications"), show: true },
    {
      href: "/settings/users",
      label: t("users"),
      show: can(ctx, "user.manageStaff") || can(ctx, "user.manageClientAccounts"),
    },
    { href: "/settings/services", label: t("services"), show: can(ctx, "quotation.manage") },
    { href: "/catalog/units", label: t("units"), show: can(ctx, "catalog.view") },
    { href: "/catalog/regions", label: t("regions"), show: can(ctx, "catalog.view") },
  ]
    .filter((l) => l.show)
    .map((l) => {
      const group = l.href.startsWith("/settings/") ? l.href.slice("/settings/".length) : "";
      return { ...l, hint: group && t.has(`groupHints.${group}`) ? t(`groupHints.${group}`) : null };
    });
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500">
              <Card className="h-full hover:bg-surface-2">
                <span className="block font-medium text-ink-900">{l.label}</span>
                {l.hint ? <span className="mt-1 block text-sm text-ink-500">{l.hint}</span> : null}
              </Card>
            </Link>
          </li>
        ))}
      </ul>
      <Card className="mt-6 overflow-clip p-0 md:p-0">
        <div className="px-5 py-4">
          <h2 className="font-display text-lg text-ink-900">{t("numbering.title")}</h2>
          <p className="text-sm text-ink-500">{t("numbering.hint")}</p>
        </div>
        <Table stack caption={t("numbering.title")}>
          <THead>
            <tr>
              <Th>{t("numbering.document")}</Th>
              <Th>{t("numbering.format")}</Th>
              <Th>{t("numbering.last")}</Th>
            </tr>
          </THead>
          <TBody>
            {numbering.map((n) => (
              <Tr key={n.kind}>
                <Td lead className="text-ink-900">
                  {t(`numbering.kinds.${n.kind}`)}
                </Td>
                <Td label={t("numbering.format")}>
                  <bdi dir="ltr">{n.format}</bdi>
                </Td>
                <Td label={t("numbering.last")}>
                  {n.last ? <bdi dir="ltr">{n.last}</bdi> : <span className="text-ink-500">{t("numbering.none")}</span>}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
