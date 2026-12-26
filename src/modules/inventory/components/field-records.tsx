"use client";
/** "طلباتي" and "آخر الحركات" on the site store: quantities only, with what the manager said. */
import { Download, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { formatQty } from "@/lib/money";
import { MovementStatusChip } from "@/modules/projects/components/status";
import type { MovementRow, PurchaseRequestRow } from "../repo";

const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", CANCELLED: "neutral" } as const;

export function MyRequests({
  requests,
  siteWide,
  handedOver = false,
  onReceive,
  onEdit,
  onWithdraw,
}: {
  handedOver?: boolean;
  requests: PurchaseRequestRow[];
  /** The storekeeper sees everyone's requests; only their own can be edited or withdrawn here. */
  siteWide?: boolean;
  onReceive: (r: PurchaseRequestRow) => void;
  onEdit: (r: PurchaseRequestRow) => void;
  onWithdraw: (r: PurchaseRequestRow) => void;
}) {
  const t = useTranslations("fieldStore");
  const ts = useTranslations("stock");
  if (requests.length === 0)
    return (
      <Card>
        <EmptyState title={siteWide ? t("noSiteRequests") : t("noRequests")} body={t("noRequestsBody")} />
      </Card>
    );
  return (
    <ul className="space-y-2">
      {requests.map((r) => (
        <li key={r.id}>
          <Card className="space-y-3 p-4" data-testid="my-request">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusChip tone={r.returned ? "danger" : r.complete ? "gold" : TONE[r.status]}>
                {r.returned ? t("returned") : r.complete ? t("complete") : ts(`requestStatus.${r.status}`)}
              </StatusChip>
              <span className="text-xs text-ink-500">
                <DateText value={r.createdAt} />
              </span>
            </div>
            <ul className="space-y-1">
              {r.lines.map((l, i) => (
                <li key={i} className="text-sm text-ink-900">
                  {l.material} · <QtyText value={l.qty} unit={l.unit} />
                  {r.status === "APPROVED" ? (
                    <span className="block text-xs text-ink-500">
                      {t("receivedOf", { received: formatQty(l.received), qty: formatQty(l.qty), unit: l.unit })}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {r.neededBy ? (
              <p className="text-xs text-ink-500">
                {ts("neededBy")}: <DateText value={r.neededBy} />
              </p>
            ) : null}
            {r.note ? <p className="text-xs text-ink-500">{r.note}</p> : null}
            {r.decisionNote ? (
              <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
                {t("managerNote")}: {r.decisionNote}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {r.status === "APPROVED" && !r.complete && !handedOver ? (
                <Button variant="secondary" className="min-h-11 flex-1" onClick={() => onReceive(r)}>
                  <Download aria-hidden />
                  {t("receiveRequest")}
                </Button>
              ) : null}
              {r.returned && r.mine && !handedOver ? (
                <Button variant="secondary" className="min-h-11 flex-1" onClick={() => onEdit(r)}>
                  <Pencil aria-hidden />
                  {t("editRequest")}
                </Button>
              ) : null}
              {r.status === "PENDING" && r.mine ? (
                <Button variant="quiet-danger" className="min-h-11" onClick={() => onWithdraw(r)}>
                  <Trash2 aria-hidden />
                  {t("withdraw")}
                </Button>
              ) : null}
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export function LastMovements({ rows }: { rows: MovementRow[] }) {
  const t = useTranslations("fieldStore");
  const ts = useTranslations("stock");
  if (rows.length === 0)
    return (
      <Card>
        <EmptyState title={ts("historyEmpty")} />
      </Card>
    );
  return (
    <ul className="space-y-2">
      {rows.map((m) => (
        <li key={m.id}>
          <Card className="space-y-1 p-4" data-testid="movement">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-ink-900">
                {ts(`types.${m.type}`)} · {m.material}
              </p>
              <MovementStatusChip status={m.status} />
            </div>
            <p className="text-sm text-ink-700">
              <QtyText value={m.qty} unit={m.unit} />
              {m.party ? <> · {m.party}</> : null}
              {m.reversed ? <> · {ts("reversed")}</> : null}
            </p>
            {m.reason ? <p className="text-xs text-ink-500">{m.reason}</p> : null}
            {m.variance && m.status !== "POSTED" ? (
              <p className="text-xs text-warning-700">
                {ts("overText", { qty: formatQty(m.variance.overQty) })} — {m.variance.reason}
              </p>
            ) : null}
            {m.status === "REJECTED" && m.variance?.note ? (
              <p className="text-xs text-danger-600">
                {t("refusedBecause")}: {m.variance.note}
              </p>
            ) : null}
            <p className="text-xs text-ink-500">
              <DateText value={m.occurredAt} time /> · {m.by}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}
