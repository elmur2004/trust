"use client";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { EmptyState } from "@/components/trust/empty-state";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";

type Visit = {
  id: string;
  scheduledAt: string;
  status: string;
  isPaid: boolean;
  address: string | null;
  outcome: string | null;
  engineerName: string | null;
  quotationId: string | null;
  client: { id: string; name: string; code: string; phone: string };
};

/** Visits grouped by Cairo day (week starts Saturday in the list order of the dates). */
export function VisitsScreen({ visits }: { visits: Visit[] }) {
  const t = useTranslations("crm");
  const locale = useLocale();
  const day = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Cairo",
  });
  const time = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });
  const key = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const groups = new Map<string, Visit[]>();
  for (const v of visits) groups.set(key(v.scheduledAt), [...(groups.get(key(v.scheduledAt)) ?? []), v]);
  if (visits.length === 0) return <EmptyState title={t("noVisits")} body={t("visitsHint")} />;
  return (
    <div className="space-y-6">
      {[...groups.entries()].map(([k, vs]) => (
        <section key={k} aria-label={day.format(new Date(vs[0]!.scheduledAt))}>
          <h2 className="mb-2 font-display text-base text-ink-900">{day.format(new Date(vs[0]!.scheduledAt))}</h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {vs.map((v) => (
              <li key={v.id}>
                <Card className="space-y-1 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-500 tabular">{time.format(new Date(v.scheduledAt))}</span>
                    <StatusChip tone={v.status === "DONE" ? "success" : v.status === "CANCELLED" ? "neutral" : "info"}>
                      {t(`visit.statuses.${v.status}`)}
                    </StatusChip>
                  </div>
                  <Link
                    href={`/clients/${v.client.id}`}
                    className="block text-base font-medium text-ink-900 hover:underline"
                  >
                    {v.client.name}
                  </Link>
                  <p className="text-ink-500">
                    <a href={`tel:${v.client.phone}`} className="tap-area hover:underline">
                      <bdi dir="ltr">{v.client.phone}</bdi>
                    </a>
                    {v.address ? ` · ${v.address}` : ""}
                  </p>
                  <p className="text-ink-500">
                    {v.engineerName ?? t("visit.noEngineer")} · {v.isPaid ? t("visit.paidYes") : t("visit.free")}
                  </p>
                  {v.outcome ? <p className="text-ink-700">{v.outcome}</p> : null}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
