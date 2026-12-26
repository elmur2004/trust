import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Card } from "@/components/ui/skeleton";
import { dmy } from "@/lib/time";
import type { PortalInvoiceDTO, PortalPaymentDTO } from "../dto.portal";
import { PortalPdfButton } from "./pdf-button";

const TONE = { ISSUED: "warning", PARTIALLY_PAID: "info", PAID: "success" } as const;

/** Invoices with paid, open, due date and PDF, then the payments made on them. */
export async function InvoiceList({
  invoices,
  payments,
  title,
}: {
  invoices: PortalInvoiceDTO[];
  payments: PortalPaymentDTO[];
  /** A heading for the list when it is one part of a page. */
  title?: string;
}) {
  const t = await getTranslations("portalPages");
  const tc = await getTranslations("common");
  const tm = await getTranslations("payments.methods");
  return (
    <>
      <Card className="p-0 md:p-0">
        {title ? <h2 className="px-4 pt-4 font-display text-lg text-ink-900 md:px-6">{title}</h2> : null}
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
                  {i.dueDate && i.status !== "PAID" ? (
                    <p className="text-xs text-ink-500">{t("dueOn", { date: dmy(i.dueDate) })}</p>
                  ) : null}
                </div>
                <SumList className="gap-x-3 gap-y-0.5">
                  <SumRow label={t("total")} strong>
                    <MoneyText value={i.total} />
                  </SumRow>
                  <SumRow label={t("paid")}>
                    <MoneyText value={i.paid} />
                  </SumRow>
                  {i.status !== "PAID" ? (
                    <SumRow label={t("open")}>
                      <MoneyText value={i.open} />
                    </SumRow>
                  ) : null}
                </SumList>
                <PortalPdfButton
                  url={`/api/pdf/invoice/${i.id}`}
                  label={t("invoicePdf")}
                  name={i.number ?? ""}
                  className="max-md:col-span-2 max-md:w-fit"
                />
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
    </>
  );
}
