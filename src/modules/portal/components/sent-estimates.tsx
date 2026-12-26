import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { formatQty } from "@/lib/money";
import { dmy } from "@/lib/time";
import type { PortalSentEstimateDTO } from "../dto.portal";
import { PortalPdfButton } from "./pdf-button";

/** Estimates waiting for the client's decision: read-only. The office records the decision (no buttons here). */
export async function SentEstimates({ estimates }: { estimates: PortalSentEstimateDTO[] }) {
  if (!estimates.length) return null;
  const t = await getTranslations("portalPages");
  return (
    <Card id="sent" className="scroll-mt-4 space-y-4">
      <div>
        <h2 className="font-display text-lg text-ink-900">{t("sentTitle")}</h2>
        <p className="mt-1 text-sm text-ink-700">{t("sentNote")}</p>
      </div>
      {estimates.map((e) => (
        <section key={e.versionId} className="space-y-3 rounded-2xl border border-ink-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-medium text-ink-900">{e.title}</h3>
              <p className="text-xs text-ink-500">
                <bdi dir="ltr">{e.number}</bdi> · {t("version", { n: e.versionNo })}
                {e.date ? ` · ${t("sentOn", { date: dmy(e.date) })}` : ""}
                {e.validUntil ? ` · ${t("validUntil", { date: dmy(e.validUntil) })}` : ""}
              </p>
            </div>
            <StatusChip tone="warning">{t("coStatus.PENDING_CLIENT")}</StatusChip>
          </div>
          <p className="font-display text-xl text-ink-900">
            <MoneyText value={e.total} />
          </p>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink-900">
              {t("showItems")}
            </summary>
            <div className="space-y-3">
              {e.sections.map((s, i) => (
                <div key={i}>
                  <h4 className="text-sm font-medium text-ink-900">{s.title}</h4>
                  <ul className="divide-y divide-ink-100">
                    {s.lines.map((l, k) => (
                      <li key={k} className="flex flex-wrap items-start justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0 flex-1 text-ink-900">{l.description}</span>
                        <span className="whitespace-nowrap text-ink-700 tabular">
                          <bdi dir="ltr">{formatQty(l.qty)}</bdi> {l.unit}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
          <PortalPdfButton url={`/api/pdf/estimate/${e.versionId}`} label={t("estimatePdf")} name={e.title} />
        </section>
      ))}
    </Card>
  );
}
