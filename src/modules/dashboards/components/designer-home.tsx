/** A designer's "Today": their coming visits and the few screens that are theirs, instead of an empty page. */
import { BellRing, CalendarCheck, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { Card } from "@/components/ui/skeleton";
import { can, LIST, type Ctx } from "@/lib/auth/permissions";
import { myVisits } from "@/modules/crm/repo";
import { LinkRow } from "./link-row";

export async function DesignerHome({ ctx }: { ctx: Ctx }) {
  const t = await getTranslations("dashboard.designer");
  // the open ones, the soonest first (a day already passed stays until the visit is closed)
  const coming = (await myVisits(ctx)).filter((v) => v.status === "SCHEDULED").slice(0, 5);
  const links = [
    { href: "/field/visits", icon: CalendarCheck, label: t("allVisits"), show: true },
    { href: "/field/payslip", icon: Wallet, label: t("payslip"), show: can(ctx, "payroll.viewOwnPayslip", LIST) },
    { href: "/field/notifications", icon: BellRing, label: t("notifications"), show: true },
  ];
  return (
    <>
      <Card className="p-4" data-testid="designer-visits">
        <h2 className="font-display text-lg text-ink-900">{t("visits")}</h2>
        {coming.length === 0 ? (
          <p className="mt-2 text-sm text-ink-500">{t("noVisits")}</p>
        ) : (
          <ul className="-mx-3 mt-2 divide-y divide-ink-100">
            {coming.map((v) => (
              <li key={v.id}>
                <LinkRow
                  href="/field/visits"
                  label={
                    <>
                      <span className="block">{v.clientName}</span>
                      <span className="text-xs text-ink-500">
                        <DateText value={v.scheduledAt} time />
                        {v.address ? ` · ${v.address}` : ""}
                      </span>
                    </>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="p-1 md:p-1">
        <h2 className="sr-only">{t("links")}</h2>
        <ul className="divide-y divide-ink-100">
          {links
            .filter((l) => l.show)
            .map(({ href, icon: Icon, label }) => (
              <li key={href}>
                <LinkRow
                  href={href}
                  label={
                    <span className="flex items-center gap-3">
                      <Icon className="size-5 text-ink-500" aria-hidden />
                      {label}
                    </span>
                  }
                />
              </li>
            ))}
        </ul>
      </Card>
    </>
  );
}
