import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { portalHome } from "@/modules/portal/repo";

/** Portal home: progress, next payment, due invoices and "النهارده حصل إيه" (client wording only). */
export default async function PortalProjectHome({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const h = await portalHome(ctx, projectId);
  const t = await getTranslations("portalPages");
  const tf = await getTranslations("portalGallery");
  const ts = await getTranslations("projectStatus");
  return (
    <div className="space-y-6">
      <section className="rounded-card p-6 text-ink-950 bg-gold-gradient md:p-8">
        <p className="text-sm text-ink-900">{ts(h.project.status)}</p>
        <h1 className="mt-1 font-display text-2xl text-ink-950">{h.project.name}</h1>
        <p className="mt-4 text-sm text-ink-900">{t("progress")}</p>
        {h.progress !== null ? (
          <div className="mt-1 flex items-center gap-3">
            <div
              className="h-3 flex-1 overflow-hidden rounded-full bg-ink-950/15"
              role="progressbar"
              aria-valuenow={Number(h.progress)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t("progress")}
            >
              <div className="h-full rounded-full bg-ink-950" style={{ width: `${h.progress}%` }} />
            </div>
            <bdi dir="ltr" className="font-display text-2xl tabular">
              {h.progress}%
            </bdi>
          </div>
        ) : (
          <p className="text-sm text-ink-900">{t("progressUnknown")}</p>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2">
          <h2 className="font-display text-lg text-ink-900">{t("nextPayment")}</h2>
          {h.nextMilestone ? (
            <>
              <p className="text-ink-900">{h.nextMilestone.label}</p>
              <p className="font-display text-xl">
                <MoneyText value={h.nextMilestone.amount} />
              </p>
            </>
          ) : (
            <p className="text-sm text-ink-500">—</p>
          )}
        </Card>
        <Card className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg text-ink-900">{t("openInvoices")}</h2>
            <Link
              href={`/portal/${projectId}/invoices`}
              className="text-sm text-ink-700 underline-offset-4 hover:underline"
            >
              {t("invoicesTitle")}
            </Link>
          </div>
          {h.openInvoices.length === 0 ? (
            <p className="text-sm text-ink-500">{t("noOpen")}</p>
          ) : (
            <ul className="space-y-2">
              {h.openInvoices.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2">
                  <bdi dir="ltr" className="text-sm text-ink-700">
                    {i.number}
                  </bdi>
                  <MoneyText value={i.open} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg text-ink-900">{tf("feed")}</h2>
          <Link
            href={`/portal/${projectId}/estimate`}
            className="text-sm text-ink-700 underline-offset-4 hover:underline"
          >
            {t("estimateTitle")}
          </Link>
        </div>
        {h.feed.length === 0 ? (
          <p className="text-sm text-ink-500">{tf("feedEmpty")}</p>
        ) : (
          <ol className="space-y-3">
            {h.feed.map((d) => (
              <li key={d.workDate}>
                <p className="text-sm font-medium text-ink-700">
                  <bdi dir="ltr">{d.workDate.split("-").reverse().join("/")}</bdi>
                </p>
                <ul className="ms-4 list-disc text-ink-900">
                  {d.items.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                {d.note ? <p className="text-sm text-ink-700">{d.note}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
