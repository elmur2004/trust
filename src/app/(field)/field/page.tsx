import { CalendarCheck, ChevronLeft, MapPin, Wallet } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { StatusChip } from "@/components/trust/status-chip";
import { MoneyText } from "@/components/trust/money-text";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { cairoHm } from "@/lib/time";
import { SetupCard } from "@/modules/attendance/components/setup-card";
import { TodayAttendance } from "@/modules/attendance/components/today-attendance";
import { myVisitsToday } from "@/modules/crm/repo";
import { myCustody } from "@/modules/custody/repo";
import { DesignerHome } from "@/modules/dashboards/components/designer-home";
import { ownPayslips } from "@/modules/payroll/repo";
import { listProjects } from "@/modules/projects/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "today");

export default async function FieldToday() {
  const ctx = await requireCtx();
  const t = await getTranslations();
  const isStorekeeper = ctx.role === "STOREKEEPER";
  const canSeeProjects = ctx.role === "SITE_ENGINEER" || isStorekeeper;
  const [projects, custody, payslips] = await Promise.all([
    canSeeProjects ? listProjects(ctx) : Promise.resolve([]),
    can(ctx, "custody.spend", { list: true, ownerUserId: ctx.userId }) ? myCustody(ctx) : Promise.resolve(null),
    can(ctx, "payroll.viewOwnPayslip", LIST) ? ownPayslips(ctx) : Promise.resolve([]),
  ]);
  const visits = can(ctx, "visit.viewOwn", LIST) ? await myVisitsToday(ctx) : 0;
  // the payslip card shows only while its dispute window is open
  const openPayslip = payslips.find((p) => p.status === "DISPUTE_WINDOW" && p.windowEndsAt);
  const firstName = (ctx.name ?? "").replace(/^(م|أ|د)\.\s*/u, "").split(" ")[0] ?? "";

  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">
        {t(cairoHm(new Date()) < "12:00" ? "field.today.greeting" : "field.today.greetingEvening", { name: firstName })}
      </h1>

      {canSeeProjects ? (
        <>
          <SetupCard username={ctx.username ?? ctx.userId} />
          <TodayAttendance userId={ctx.userId} />
        </>
      ) : null}

      {ctx.role === "DESIGNER" ? <DesignerHome ctx={ctx} /> : null}

      {visits && ctx.role !== "DESIGNER" ? (
        <Link href="/field/visits" className="block rounded-card">
          <Card className="flex min-h-16 items-center gap-3 p-4" data-testid="visits-today">
            <CalendarCheck className="size-5 text-gold-700" aria-hidden />
            <span className="min-w-0 flex-1 font-medium text-ink-900">{t("crm.field.todayCard", { n: visits })}</span>
            <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
          </Card>
        </Link>
      ) : null}

      {openPayslip ? (
        <Link href={`/field/payslip/${openPayslip.id}`} className="block rounded-card">
          <Card className="flex min-h-16 items-center gap-3 bg-gold-50 p-4">
            <Wallet className="size-5 text-gold-700" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-ink-900">
                {t("fieldPayslip.month", { month: openPayslip.month, year: openPayslip.year })}
              </span>
              <span className="block text-sm text-ink-700">{t("field.today.payslipHint")}</span>
            </span>
            <MoneyText value={openPayslip.net} />
            <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
          </Card>
        </Link>
      ) : null}

      {custody ? (
        <Link href="/field/custody" className="block rounded-card">
          <Card className="flex min-h-16 items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-ink-500">{t("field.today.custody")}</span>
              <MoneyText value={custody.balance} className="font-display text-xl text-ink-900" />
            </span>
            {custody.pending.length ? (
              <StatusChip tone="warning">{t("custody.pendingCount", { n: custody.pending.length })}</StatusChip>
            ) : null}
            <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
          </Card>
        </Link>
      ) : null}

      {isStorekeeper ? (
        <Card>
          <p className="text-sm text-ink-700">{t("field.today.storekeeperHint")}</p>
        </Card>
      ) : null}

      {canSeeProjects ? (
        <section aria-labelledby="my-sites">
          <h2 id="my-sites" className="mb-2 text-sm font-medium text-ink-500">
            {t("field.today.myProjects")}
          </h2>
          {projects.length === 0 ? (
            <Card>
              <EmptyState title={t("field.today.noProjects")} />
            </Card>
          ) : (
            <ul className="space-y-2">
              {projects.map((p) => (
                <li key={p.id}>
                  <Card className="flex min-h-14 flex-wrap items-center gap-3 p-4" data-testid={`project-${p.code}`}>
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gold-50 text-gold-700">
                      <MapPin className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 basis-24">
                      <p className="truncate font-medium text-ink-900">{p.name}</p>
                      <p className="truncate text-xs text-ink-500">{p.address ?? p.regionName ?? p.code}</p>
                    </div>
                    <StatusChip tone={p.status === "ACTIVE" ? "success" : "neutral"}>
                      {t(`projectStatus.${p.status}`)}
                    </StatusChip>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
