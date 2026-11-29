import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";

/**
 * The polite invoice card shown instead of every page of a locked project (M10). It replaces the page content (the
 * portal header stays, so the client can still switch project or sign out) and scrolls with the page at 390 px.
 */
export async function PortalLockedScreen({
  amountDue,
  invoiceNumber,
  instructions,
}: {
  amountDue: string;
  invoiceNumber?: string;
  instructions?: React.ReactNode;
}) {
  const t = await getTranslations("portal.locked");
  return (
    <div className="grid min-h-[60dvh] place-items-center py-6">
      <section
        aria-labelledby="lock-title"
        aria-describedby="lock-body"
        className="w-full max-w-md rounded-card bg-surface p-5 text-center shadow-pop sm:p-8"
      >
        <h1 id="lock-title" className="font-display text-xl text-ink-900">
          {t("title")}
        </h1>
        <p id="lock-body" className="mt-2 text-sm text-ink-500">
          {t("body")}
        </p>
        <p className="mt-6 font-display text-3xl">
          <MoneyText value={amountDue} />
        </p>
        {invoiceNumber ? (
          <p className="mt-1 text-xs text-ink-500">
            <bdi dir="ltr">{invoiceNumber}</bdi>
          </p>
        ) : null}
        {instructions ? <div className="mt-6 text-start text-sm text-ink-700">{instructions}</div> : null}
      </section>
    </div>
  );
}
