import { FileText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { portalInvoices } from "@/modules/portal/repo";

const TONE = { ISSUED: "warning", PARTIALLY_PAID: "info", PAID: "success" } as const;

/** The client's invoices (with PDFs) and payments. */
export default async function PortalProjectInvoices({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const t = await getTranslations("portalPages");
  const tm = await getTranslations("payments.methods");
  const { invoices, payments } = await portalInvoices(ctx, projectId);
  const dmy = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl text-ink-900">{t("invoicesTitle")}</h1>
      <Card className="p-0 md:p-0">
        {invoices.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-500">{t("noInvoices")}</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink-900">
                    <bdi dir="ltr">{i.number}</bdi>
                  </p>
                  <p className="text-xs text-ink-500">
                    {i.lines.map((l) => l.description).join("، ")} · {t("dueOn", { date: dmy(i.dueDate) })}
                  </p>
                </div>
                <div className="text-end text-sm">
                  <p>
                    {t("total")}: <MoneyText value={i.total} />
                  </p>
                  <p className="text-ink-500">
                    {t("open")}: <MoneyText value={i.open} />
                  </p>
                </div>
                <StatusChip tone={TONE[i.status]}>{t(`invoiceStatus.${i.status}`)}</StatusChip>
                <a
                  href={`/api/pdf/invoice/${i.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="grid size-11 place-items-center rounded-full border border-ink-200 hover:bg-ink-100"
                  aria-label={`${t("invoicePdf")} ${i.number ?? ""}`}
                >
                  <FileText aria-hidden className="size-4" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="space-y-2">
        <h2 className="font-display text-lg text-ink-900">{t("payments")}</h2>
        {payments.length === 0 ? (
          <p className="text-sm text-ink-500">{t("noPayments")}</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm text-ink-700">
                  <bdi dir="ltr">{dmy(p.date)}</bdi> · {tm(p.method)} · <bdi dir="ltr">{p.invoices.join(", ")}</bdi>
                </span>
                <MoneyText value={p.amount} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
