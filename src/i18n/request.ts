import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";

export const LOCALES = ["ar", "en"] as const;
export const DEFAULT_LOCALE = "ar";

export default getRequestConfig(async () => {
  const fromCookie = (await cookies()).get("locale")?.value;
  const locale = (LOCALES as readonly string[]).includes(fromCookie ?? "") ? fromCookie! : DEFAULT_LOCALE;
  return {
    locale,
    timeZone: "Africa/Cairo",
    messages: (await import(`./messages/${locale}.json`)).default,
    formats: { number: { money: { minimumFractionDigits: 2, maximumFractionDigits: 2 } } },
  };
});
