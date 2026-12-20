"use client";
import { useTranslations } from "next-intl";
import { useUrlParams } from "@/components/trust/url-filters";
import { DateInput } from "@/components/ui/date-input";

/** From/to Cairo dates in the URL (the repo turns them into the day's UTC bounds). */
export function AuditDates({ from, to }: { from: string; to: string }) {
  const t = useTranslations("audit");
  const { set } = useUrlParams();
  return (
    <>
      <div className="flex items-center gap-2 text-sm text-ink-500">
        <label htmlFor="au-from">{t("from")}</label>
        <DateInput
          className="w-40"
          id="au-from"
          value={from}
          max={to || undefined}
          onValueChange={(v) => set({ from: v, page: "" })}
        />
      </div>
      <div className="flex items-center gap-2 text-sm text-ink-500">
        <label htmlFor="au-to">{t("to")}</label>
        <DateInput
          className="w-40"
          id="au-to"
          value={to}
          min={from || undefined}
          onValueChange={(v) => set({ to: v, page: "" })}
        />
      </div>
    </>
  );
}
