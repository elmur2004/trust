import { FileText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { dmy } from "@/lib/time";
import { portalInvoices } from "@/modules/portal/repo";

const TONE = { ISSUED: "warning", PARTIALLY_PAID: "info", PAID: "success" } as const;

/** The client's invoices (with PDFs) and payments. */
export default async function PortalProjectInvoices({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const t = await getTranslations("portalPages");
  const tc = await getTranslations("common");
  const tm = await getTranslations("payments.methods");
  const { invoices, payments } = await portalInvoices(ctx, projectId);
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl text-ink-900">{t("invoicesTitle")}</h1>
      <Card className="p-0 md:p-0">
        {invoices.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-500">{t("noInvoices")}</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {invoices.map((i) => (
              <li
                key={i.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 p-4 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-center md:px-6"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-ink-900">
                    <bdi dir="ltr">{i.number}</bdi>
                    <StatusChip tone={TONE[i.status]}>{t(`invoiceStatus.${i.status}`)}</StatusChip>
                  </p>
                  <p className="mt-0.5 text-sm text-ink-700">
                    {i.lines.map((l) => l.description).join(tc("listSeparator"))}
                  </p>
                  {i.dueDate ? <p className="text-xs text-ink-500">{t("dueOn", { date: dmy(i.dueDate) })}</p> : null}
                </div>
                <SumList className="gap-x-3 gap-y-0.5">
                  <SumRow label={t("total")} strong>
                    <MoneyText value={i.total} />
                  </SumRow>
                  {i.status !== "PAID" ? (
                    <SumRow label={t("open")}>
                      <MoneyText value={i.open} />
                    </SumRow>
                  ) : null}
                </SumList>
                <Button variant="secondary" size="sm" asChild className="max-md:col-span-2 max-md:w-fit">
                  <a
                    href={`/api/pdf/invoice/${i.id}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${t("invoicePdf")} ${i.number ?? ""}`}
                  >
                    <FileText aria-hidden />
                    {t("pdf")}
                  </a>
                </Button>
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
                  <DateText value={p.date} /> · {tm(p.method)} · <bdi dir="ltr">{p.invoices.join(", ")}</bdi>
                </span>
                <MoneyText value={p.amount} className="font-medium text-ink-900" />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
