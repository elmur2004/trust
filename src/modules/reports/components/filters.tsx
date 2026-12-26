"use client";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useUrlParams, SelectFilter } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";

/** Site, engineer and day of the review queue, kept in the URL. */
export function QueueFilters({
  projects,
  engineers,
}: {
  projects: { id: string; name: string }[];
  engineers: { id: string; name: string }[];
}) {
  const t = useTranslations("reports.filters");
  const { sp, set } = useUrlParams();
  const date = sp.get("date") ?? "";
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <SelectFilter
        param="project"
        label={t("site")}
        allLabel={t("allSites")}
        options={projects.map((p) => ({ value: p.id, label: p.name }))}
      />
      <SelectFilter
        param="engineer"
        label={t("engineer")}
        allLabel={t("allEngineers")}
        options={engineers.map((e) => ({ value: e.id, label: e.name }))}
      />
      <DateInput aria-label={t("date")} className="w-44" value={date} onValueChange={(v) => set({ date: v })} />
      {date || sp.get("project") || sp.get("engineer") ? (
        <Button size="sm" variant="ghost" onClick={() => set({ date: null, project: null, engineer: null })}>
          <X aria-hidden />
          {t("clear")}
        </Button>
      ) : null}
    </div>
  );
}
