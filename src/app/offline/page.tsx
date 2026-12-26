import { WifiOff } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "offline");

export const dynamic = "force-static";

/** Shown by the service worker when a page cannot load offline. */
export default async function OfflinePage() {
  const t = await getTranslations("offline");
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-6 text-center">
      <div className="max-w-sm space-y-3">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-gold-50 text-gold-700">
          <WifiOff aria-hidden className="size-7" />
        </span>
        <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
        <p className="text-sm text-ink-500">{t("body")}</p>
        <a href="/field" className="inline-flex min-h-12 items-center rounded-full bg-ink-950 px-6 text-cream">
          {t("retry")}
        </a>
      </div>
    </main>
  );
}
