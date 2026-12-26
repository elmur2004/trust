import { ChevronLeft, Images, Receipt } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { dmy } from "@/lib/time";
import { ClientDocuments } from "@/modules/portal/components/client-documents";
import { portalHome } from "@/modules/portal/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "portalProject");

/**
 * Portal home, in the order a client asks: how far along is my place, does anyone need an answer from me, what do I
 * pay next, what happened this week (client wording only), and then the client's own documents.
 */
export default async function PortalProjectHome({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const h = await portalHome(ctx, projectId);
  const t = await getTranslations("portalPages");
  const tf = await getTranslations("portalGallery");
  const ts = await getTranslations("projectStatus");
  const base = `/portal/${projectId}`;
  const a = h.awaiting;
  const waiting = [
    h.waitingChangeOrders && {
      href: `${base}/estimate`,
      text: t("changeOrdersWaiting", { n: h.waitingChangeOrders }),
    },
    a.estimates && { href: `${base}/estimate#sent`, text: t("waitingEstimate", { n: a.estimates }) },
    a.invoices && { href: `${base}/invoices`, text: t("waitingInvoices", { n: a.invoices }) },
    a.unread && { href: `${base}/chat`, text: t("waitingUnread", { n: a.unread }) },
  ].filter((w) => !!w);
  return (
    <div className="space-y-4 md:space-y-6">
      <section className="rounded-card p-6 text-ink-950 bg-gold-gradient md:p-8">
        <p className="text-sm">{ts(h.project.status)}</p>
        <h1 className="mt-1 font-display text-2xl text-balance">{h.project.name}</h1>
        {h.stage?.current || h.stage?.next ? (
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {h.stage.current ? (
              <div className="flex gap-1">
                <dt>{t("stageCurrent")}:</dt>
                <dd className="font-medium">{h.stage.current}</dd>
              </div>
            ) : null}
            {h.stage.next ? (
              <div className="flex gap-1">
                <dt>{t("stageNext")}:</dt>
                <dd className="font-medium">{h.stage.next}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {h.progress !== null ? (
          <div className="mt-6">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm">{t("progress")}</p>
              <bdi dir="ltr" className="font-display text-3xl tabular">
                {h.progress}%
              </bdi>
            </div>
            {/* the progress is drawn as a measured length: the whole line is the project, the heavy part is done */}
            <div
              className="relative mt-2 h-4"
              role="progressbar"
              aria-valuenow={Number(h.progress)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t("progress")}
            >
              <div className="absolute inset-x-0 inset-y-0 my-auto h-4 text-ink-950/70 dimension-line" />
              <div
                className="absolute inset-y-0 start-0 my-auto h-1.5 rounded-full bg-ink-950"
                style={{ width: `${h.progress}%` }}
              />
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm">
            {t("progress")}: {t("progressUnknown")}
          </p>
        )}
      </section>

      {waiting.length ? (
        <Card className="space-y-1 ring-1 ring-gold-400">
          <h2 className="font-display text-lg text-ink-900">{t("waitingTitle")}</h2>
          <ul className="divide-y divide-ink-100">
            {waiting.map((w) => (
              <li key={w.href}>
                <Link
                  href={w.href}
                  className="flex min-h-11 items-center justify-between gap-3 py-2 text-ink-900 hover:underline focus-visible:outline-2 focus-visible:outline-gold-500"
                >
                  <span className="min-w-0">{w.text}</span>
                  <ChevronLeft className="size-4 shrink-0 ltr:rotate-180" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-3">
        <Card className="lg:order-last">
          <h2 className="font-display text-lg text-ink-900">{t("invoicesTitle")}</h2>
          {h.openInvoices.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">{t("noOpen")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-ink-100">
              {h.openInvoices.map((i) => (
                <li key={i.id} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <bdi dir="ltr" className="text-ink-900">
                      {i.number}
                    </bdi>
                    {i.dueDate ? (
                      <span className="block text-xs text-ink-500">{t("dueOn", { date: dmy(i.dueDate) })}</span>
                    ) : null}
                  </span>
                  <MoneyText value={i.open} className="font-medium text-ink-900" />
                </li>
              ))}
            </ul>
          )}
          {h.nextMilestone ? (
            <div className="mt-3 border-t border-ink-200 pt-3">
              <p className="text-xs text-ink-500">{t("nextPayment")}</p>
              <div className="mt-0.5 flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 text-ink-900">{h.nextMilestone.label}</span>
                <MoneyText value={h.nextMilestone.amount} className="font-medium text-ink-900" />
              </div>
              {h.nextMilestone.dueDate ? (
                <p className="text-xs text-ink-500">{t("dueOn", { date: dmy(h.nextMilestone.dueDate) })}</p>
              ) : null}
            </div>
          ) : null}
          <Button variant="secondary" className="mt-4 w-full" asChild>
            <Link href={`${base}/invoices`}>
              <Receipt aria-hidden />
              {t("allInvoices")}
            </Link>
          </Button>
        </Card>

        <div className="space-y-4 md:space-y-6 lg:col-span-2">
          <Card>
            <h2 className="font-display text-lg text-ink-900">{tf("feed")}</h2>
            {h.feed.length === 0 ? (
              <p className="mt-2 text-sm text-ink-500">{tf("feedEmpty")}</p>
            ) : (
              <ol className="mt-2 divide-y divide-ink-100">
                {h.feed.map((d) => (
                  <li key={d.workDate} className="gap-4 py-3 sm:grid sm:grid-cols-[9rem_minmax(0,1fr)]">
                    <p className="text-sm text-ink-500">
                      <DateText value={d.workDate} weekday />
                    </p>
                    <div>
                      <ul className="ms-4 list-disc text-ink-900 marker:text-gold-500 max-sm:mt-1">
                        {d.items.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                      {d.note ? <p className="mt-1 text-sm text-ink-700">{d.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          {h.photos.length ? (
            <Card>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg text-ink-900">{t("latestPhotos")}</h2>
                <Button variant="ghost" size="sm" asChild>
                  <Link href={`${base}/gallery`}>
                    <Images aria-hidden />
                    {t("allPhotos")}
                  </Link>
                </Button>
              </div>
              <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {h.photos.map((m) => (
                  <li key={m.id}>
                    <Link
                      href={`${base}/gallery`}
                      className="block overflow-clip rounded-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                      <img
                        src={`/api/media/${m.id}?thumb=1`}
                        alt={m.caption ?? tf("photoAlt", { date: m.takenOn ? dmy(m.takenOn) : "" })}
                        loading="lazy"
                        className="aspect-square w-full bg-ink-100 object-cover"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
      <ClientDocuments ctx={ctx} />
    </div>
  );
}
