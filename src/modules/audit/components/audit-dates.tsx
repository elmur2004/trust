"use client";
import { useTranslations } from "next-intl";
import { useUrlParams } from "@/components/trust/url-filters";
import { Field, Input } from "@/components/ui/input";

/** From/to Cairo dates in the URL (the repo turns them into the day's UTC bounds). */
export function AuditDates({ from, to }: { from: string; to: string }) {
  const t = useTranslations("audit");
  const { set } = useUrlParams();
  return (
    <>
      <Field id="au-from" label={t("from")} className="w-44">
        <Input
          id="au-from"
          type="date"
          dir="ltr"
          value={from}
          max={to || undefined}
          onChange={(e) => set({ from: e.target.value, page: "" })}
        />
      </Field>
      <Field id="au-to" label={t("to")} className="w-44">
        <Input
          id="au-to"
          type="date"
          dir="ltr"
          value={to}
          min={from || undefined}
          onChange={(e) => set({ to: e.target.value, page: "" })}
        />
      </Field>
    </>
  );
}
