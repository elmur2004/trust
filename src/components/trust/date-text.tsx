"use client";
import { useLocale, useTranslations } from "next-intl";
import { BUSINESS_TZ, dmy } from "@/lib/time";

/**
 * A date as dd/mm/yyyy (Cairo), isolated so it never flips inside Arabic text. `weekday` puts the day's name first,
 * `time` adds the clock time. `null` prints an em dash, the app's sign for "not set".
 */
export function DateText({
  value,
  time,
  weekday,
  className,
}: {
  value: string | Date | null | undefined;
  time?: boolean;
  weekday?: boolean;
  className?: string;
}) {
  const locale = useLocale();
  const t = useTranslations("common");
  if (!value)
    return (
      <span className={className}>
        <span aria-hidden>—</span>
        <span className="sr-only">{t("notSet")}</span>
      </span>
    );
  const l = locale === "en" ? "en-GB" : "ar-EG-u-nu-latn";
  const dateOnly = typeof value === "string" && value.length === 10;
  const at = new Date(value);
  return (
    <time
      dateTime={typeof value === "string" ? value : value.toISOString()}
      className={className ? `whitespace-nowrap ${className}` : "whitespace-nowrap"}
    >
      {weekday ? (
        <>{new Intl.DateTimeFormat(l, { weekday: "long", timeZone: dateOnly ? "UTC" : BUSINESS_TZ }).format(at)} </>
      ) : null}
      <bdi dir="ltr" className="tabular">
        {dmy(value)}
      </bdi>
      {time && !dateOnly ? (
        <>
          {" · "}
          <bdi className="tabular">
            {new Intl.DateTimeFormat(l, { timeStyle: "short", timeZone: BUSINESS_TZ }).format(at)}
          </bdi>
        </>
      ) : null}
    </time>
  );
}
