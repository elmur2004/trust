import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

/** `export const generateMetadata = titleFrom("catalog", "tabs.items")` — page titles come from messages/*.json. */
export const titleFrom = (namespace: string, key: string) => async (): Promise<Metadata> => {
  const t = await getTranslations(namespace);
  return { title: t(key) };
};
