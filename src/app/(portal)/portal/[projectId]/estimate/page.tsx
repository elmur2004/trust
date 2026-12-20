import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { formatQty } from "@/lib/money";
import { ChangeOrderDecision } from "@/modules/portal/components/change-order-decision";
import { portalEstimate } from "@/modules/portal/repo";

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
          <p className="text-ink-700">
            {t("agreedTotal")}: <MoneyText value={e.total} className="font-display text-xl" />
          </p>
        ) : null}
      </div>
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
      {e.sections.length === 0 ? (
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
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}
