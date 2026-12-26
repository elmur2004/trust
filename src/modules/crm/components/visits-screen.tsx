"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { EmptyState } from "@/components/trust/empty-state";
import { StatusChip } from "@/components/trust/status-chip";
import { SelectFilter, useUrlParams } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Card } from "@/components/ui/skeleton";
import { addDays } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { OfficeVisit } from "../repo";
import { MapButton, VisitActions, VisitDialog, VisitPhotos, type VisitDlg } from "./visit-parts";

export function VisitsScreen({
  start,
  visits,
  overdue,
  staff,
  canManage,
  openVisit,
}: {
  /** The Saturday the shown week starts on. */
  start: string;
  visits: OfficeVisit[];
  overdue: OfficeVisit[];
  staff: { id: string; name: string }[];
  canManage: boolean;
  openVisit: string | null;
}) {
  const t = useTranslations("crm");
  const locale = useLocale();
  const { set, pending } = useUrlParams();
  const [dlg, setDlg] = useState<VisitDlg | null>(null);
  const tag = locale === "en" ? "en-GB" : "ar-EG-u-nu-latn";
  const day = new Intl.DateTimeFormat(tag, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Cairo",
  });
  const short = new Intl.DateTimeFormat(tag, { day: "numeric", month: "long", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(tag, { timeStyle: "short", timeZone: "Africa/Cairo" });
  const key = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const groups = new Map<string, OfficeVisit[]>();
  for (const v of visits) groups.set(key(v.scheduledAt), [...(groups.get(key(v.scheduledAt)) ?? []), v]);
  const current =
    dlg && dlg.kind !== "new"
      ? { ...dlg, visit: [...overdue, ...visits].find((v) => v.id === dlg.visit.id) ?? dlg.visit }
      : dlg;

  const card = (v: OfficeVisit, withDay: boolean) => (
    <li key={v.id}>
      <Card
        data-testid={`visit-${v.id}`}
        className={cn("h-full space-y-1 text-sm", v.id === openVisit && "ring-2 ring-gold-500")}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-ink-500 tabular">
            {withDay ? `${day.format(new Date(v.scheduledAt))} · ` : ""}
            {time.format(new Date(v.scheduledAt))}
          </span>
          <StatusChip tone={v.status === "DONE" ? "success" : v.status === "CANCELLED" ? "neutral" : "info"}>
            {t(`visit.statuses.${v.status}`)}
          </StatusChip>
        </div>
        <Link
          href={`/clients/${v.client.id}`}
          className="tap-area block text-base font-medium text-ink-900 hover:underline"
        >
          {v.client.name}
        </Link>
        <p className="text-ink-500">
          <a href={`tel:${v.client.phone}`} className="tap-area hover:underline">
            <bdi dir="ltr">{v.client.phone}</bdi>
          </a>
          {v.address ? ` · ${v.address}` : ""}
        </p>
        <MapButton lat={v.lat} lng={v.lng} />
        <p className="text-ink-500">
          {v.engineerName ?? t("visit.noEngineer")} · {v.isPaid ? t("visit.paidYes") : t("visit.free")}
        </p>
        {v.notes ? <p className="whitespace-pre-line text-ink-700">{v.notes}</p> : null}
        {(v.outcome ?? v.cancelReason) ? (
          <p className="whitespace-pre-line text-ink-700">{v.outcome ?? v.cancelReason}</p>
        ) : null}
        <VisitPhotos ids={v.photos} />
        {canManage ? (
          <div className="flex flex-wrap gap-1 pt-1">
            <VisitActions visit={v} clientId={v.client.id} onOpen={setDlg} />
          </div>
        ) : null}
      </Card>
    </li>
  );
  const list = "grid gap-3 md:grid-cols-2 xl:grid-cols-3";
  const range = `${short.format(new Date(`${start}T00:00:00Z`))} – ${short.format(new Date(`${addDays(start, 6)}T00:00:00Z`))}`;

  return (
    <div className="space-y-6" aria-busy={pending || undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="icon"
            aria-label={t("visit.prevWeek")}
            onClick={() => set({ week: addDays(start, -7), visit: null })}
          >
            <ChevronRight aria-hidden className="ltr:rotate-180" />
          </Button>
          <Button variant="secondary" onClick={() => set({ week: null, visit: null })}>
            {t("visit.thisWeek")}
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label={t("visit.nextWeek")}
            onClick={() => set({ week: addDays(start, 7), visit: null })}
          >
            <ChevronLeft aria-hidden className="ltr:rotate-180" />
          </Button>
        </div>
        <p className="text-sm font-medium text-ink-900" data-testid="week-range">
          {range}
        </p>
        <SelectFilter
          param="engineer"
          label={t("visit.engineer")}
          allLabel={t("visit.allPeople")}
          options={staff.map((u) => ({ value: u.id, label: u.name }))}
          className="ms-auto"
        />
      </div>

      {overdue.length ? (
        <section aria-labelledby="overdue-visits">
          <h2 id="overdue-visits" className="mb-2 font-display text-base text-danger-600">
            {t("visit.overdue")} ({overdue.length})
          </h2>
          <ul className={list}>{overdue.map((v) => card(v, true))}</ul>
        </section>
      ) : null}

      {groups.size === 0 ? <EmptyState title={t("noVisits")} body={t("visitsHint")} /> : null}
      {[...groups.entries()].map(([k, vs]) => (
        <section key={k} aria-label={day.format(new Date(vs[0]!.scheduledAt))}>
          <h2 className="mb-2 font-display text-base text-ink-900">{day.format(new Date(vs[0]!.scheduledAt))}</h2>
          <ul className={list}>{vs.map((v) => card(v, false))}</ul>
        </section>
      ))}

      <Dialog open={current !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {current ? <VisitDialog dlg={current} staff={staff} onDone={() => setDlg(null)} /> : null}
      </Dialog>
    </div>
  );
}
