"use client";
import { useTranslations } from "next-intl";
import { useUrlParams } from "@/components/trust/url-filters";
import { Input } from "@/components/ui/input";

/** From/to Cairo dates in the URL (the repo turns them into the day's UTC bounds). */
export function AuditDates({ from, to }: { from: string; to: string }) {
  const t = useTranslations("audit");
  const { set } = useUrlParams();
  return (
    <>
      <label className="flex items-center gap-2 text-sm text-ink-500">
        {t("from")}
        <Input
          className="w-40"
          id="au-from"
          type="date"
          dir="ltr"
          value={from}
          max={to || undefined}
          onChange={(e) => set({ from: e.target.value, page: "" })}
        />
      </label>
      <label className="flex items-center gap-2 text-sm text-ink-500">
        {t("to")}
        <Input
          className="w-40"
          id="au-to"
          type="date"
          dir="ltr"
          value={to}
          min={from || undefined}
          onChange={(e) => set({ to: e.target.value, page: "" })}
        />
      </label>
    </>
  );
}
