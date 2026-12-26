import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { formatQty } from "@/lib/money";
import { ChangeOrderDecision } from "@/modules/portal/components/change-order-decision";
import { PortalPdfButton } from "@/modules/portal/components/pdf-button";
import { SentEstimates } from "@/modules/portal/components/sent-estimates";
import { portalEstimate } from "@/modules/portal/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "portalEstimate");

const TONE = { PENDING_CLIENT: "warning", APPROVED: "success", REJECTED: "danger" } as const;

/** What will be done and the agreed total, and the change orders waiting for the client's decision. */
export default async function PortalProjectEstimate({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const t = await getTranslations("portalPages");
  const e = await portalEstimate(ctx, projectId);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="font-display text-2xl text-ink-900">{t("estimateTitle")}</h1>
        {e.total ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-ink-700">
              {t("agreedTotal")}: <MoneyText value={e.total} className="font-display text-xl" />
            </p>
            {e.accepted ? <PortalPdfButton url={`/api/pdf/estimate/${e.accepted}`} label={t("estimatePdf")} /> : null}
          </div>
        ) : null}
      </div>
      <SentEstimates estimates={e.sent} />
      {e.changeOrders.length ? (
        <Card className="space-y-4">
          <h2 className="font-display text-lg text-ink-900">{t("changeOrders")}</h2>
          {e.changeOrders.map((c) => (
            <section key={c.id} className="space-y-2 rounded-2xl border border-ink-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-ink-900">
                  <bdi dir="ltr">{c.code}</bdi> — {c.title}
                </p>
                <StatusChip tone={TONE[c.status as keyof typeof TONE] ?? "neutral"}>
                  {t.has(`coStatus.${c.status}`) ? t(`coStatus.${c.status}`) : c.status}
                </StatusChip>
              </div>
              <ul className="ms-4 list-disc text-sm text-ink-700">
                {c.lines.map((l, k) => (
                  <li key={k}>
                    {l.description} · <bdi dir="ltr">{formatQty(l.qtyDelta)}</bdi> {l.unit}
                  </li>
                ))}
              </ul>
              <p className="font-display text-lg text-ink-900">
                <MoneyText value={c.total} />
              </p>
              {c.status === "PENDING_CLIENT" ? (
                <ChangeOrderDecision projectId={projectId} changeOrderId={c.id} />
              ) : null}
            </section>
          ))}
        </Card>
      ) : null}
      {e.sections.length === 0 && e.sent.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-500">{t("noEstimate")}</p>
        </Card>
      ) : (
        e.sections.map((s, i) => (
          <Card key={i} className="space-y-2">
            <h2 className="font-display text-lg text-ink-900">{s.title}</h2>
            <ul className="divide-y divide-ink-100">
              {s.lines.map((l, k) => (
                <li key={k} className="flex flex-wrap items-start justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 text-ink-900">{l.description}</span>
                  <span className="whitespace-nowrap text-ink-700 tabular">
                    <bdi dir="ltr">{formatQty(l.qty)}</bdi> {l.unit}
                  </span>
                  {l.progress !== null ? (
                    <span className="flex w-full items-center gap-2 text-xs text-ink-500">
                      <progress
                        className="h-1.5 min-w-0 flex-1 accent-ink-950"
                        max={100}
                        value={Number(l.progress)}
                        aria-label={l.description}
                      />
                      <span className="whitespace-nowrap">
                        {t("lineDone")} <bdi dir="ltr">{l.progress}%</bdi>
                      </span>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}
