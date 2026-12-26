import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import type { Ctx } from "@/lib/auth/permissions";
import { dmy } from "@/lib/time";
import { QuotationStatusChip } from "@/modules/quotations/components/status";
import { portalClientLock, portalDocuments } from "../repo";
import { InvoiceList } from "./invoice-list";
import { PortalPdfButton } from "./pdf-button";
import { SentEstimates } from "./sent-estimates";

/**
 * What belongs to the client rather than to one project: estimates awaiting a decision, quotations, and invoices
 * without a project. Nothing when there is none. While a project is locked it only says so and points at it.
 */
export async function ClientDocuments({ ctx, only }: { ctx: Ctx; only?: "invoices" }) {
  const t = await getTranslations("portalPages");
  const lock = await portalClientLock(ctx);
  if (lock)
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3" role="status">
        <p className="min-w-0 text-sm text-ink-700">{t("documentsLocked")}</p>
        <Button variant="secondary" asChild>
          <Link href={`/portal/${lock.projectId}`}>{t("showDue")}</Link>
        </Button>
      </Card>
    );
  const d = await portalDocuments(ctx);
  const invoices =
    d.invoices.length > 0 ? (
      <InvoiceList invoices={d.invoices} payments={d.payments} title={t("otherInvoices")} />
    ) : null;
  if (only === "invoices") return invoices;
  return (
    <>
      <SentEstimates estimates={d.estimates} />
      {d.quotations.length ? (
        <Card className="space-y-2">
          <h2 className="font-display text-lg text-ink-900">{t("quotations")}</h2>
          <ul className="divide-y divide-ink-100">
            {d.quotations.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-ink-900">
                    <bdi dir="ltr">{q.number}</bdi>
                    <QuotationStatusChip status={q.status} />
                  </p>
                  <p className="text-xs text-ink-500">
                    {q.date ? <DateText value={q.date} /> : null}
                    {q.validUntil && q.status === "SENT" ? ` · ${t("validUntil", { date: dmy(q.validUntil) })}` : ""}
                  </p>
                </div>
                <MoneyText value={q.total} className="font-medium text-ink-900" />
                <PortalPdfButton url={`/api/pdf/quotation/${q.id}`} label={t("quotationPdf")} name={q.number} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {invoices}
    </>
  );
}
