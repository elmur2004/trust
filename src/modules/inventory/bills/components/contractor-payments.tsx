"use client";
/** /finance/contractor-payments: every payment to a contractor on any site. Payments are recorded on the site. */
import { FileText } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { FilterBar, ListEmpty, Pager, SelectFilter } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import type { contractorPayments, paymentFilterOptions } from "../repo";
import { monthName } from "./bills-list";

export function ContractorPaymentsScreen({
  data,
  choices,
  page,
}: {
  data: Awaited<ReturnType<typeof contractorPayments>>;
  choices: Awaited<ReturnType<typeof paymentFilterOptions>>;
  page: number;
}) {
  const t = useTranslations("laborPayments");
  const tc = useTranslations("common");
  const methods = useTranslations("payments.methods");
  return (
    <>
      <FilterBar>
        <SelectFilter
          param="contractor"
          label={t("contractor")}
          allLabel={t("allContractors")}
          options={choices.contractors.map((c) => ({ value: c.id, label: c.name }))}
        />
        <SelectFilter
          param="site"
          label={t("site")}
          allLabel={t("allSites")}
          options={choices.sites.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))}
        />
        <SelectFilter
          param="month"
          label={t("month")}
          allLabel={t("allMonths")}
          options={choices.months.map((m) => ({ value: m, label: monthName(m) }))}
        />
      </FilterBar>
      <p className="mb-3 text-sm text-ink-700" aria-live="polite">
        {t("sum")}: <MoneyText value={data.sum} className="font-medium text-ink-900" />
      </p>
      <Card className="overflow-clip p-0 md:p-0">
        {data.rows.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("empty")} body={t("emptyBody")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("contractor")}</Th>
                <Th>{t("date")}</Th>
                <Th>{t("site")}</Th>
                <Th>{t("method")}</Th>
                <Th>{t("note")}</Th>
                <Th>{t("receipt")}</Th>
                <Th numeric>{t("amount")}</Th>
              </tr>
            </THead>
            <TBody>
              {data.rows.map((p) => (
                <Tr key={p.id}>
                  <Td lead className="text-ink-900">
                    {p.contractor.name}
                    {p.voided ? (
                      <StatusChip tone="neutral" className="ms-2">
                        {t("voided")}
                      </StatusChip>
                    ) : null}
                  </Td>
                  <Td label={t("date")}>
                    <DateText value={p.date} />
                  </Td>
                  <Td className="text-sm" label={t("site")}>
                    <Link className="underline underline-offset-4" href={`/projects/${p.site.id}/contractors`}>
                      {p.site.name}
                    </Link>
                  </Td>
                  <Td label={t("method")}>{methods(p.method)}</Td>
                  <Td className="text-sm" label={t("note")}>
                    {p.note ?? "—"}
                    {p.voidReason ? <span className="block text-xs text-danger-600">{p.voidReason}</span> : null}
                  </Td>
                  <Td label={t("receipt")}>
                    {p.receiptAssetId ? (
                      <Button asChild size="sm" variant="ghost">
                        <a
                          href={`/api/media/${p.receiptAssetId}`}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`${t("openReceipt")}: ${p.contractor.name}`}
                        >
                          <FileText aria-hidden />
                          {t("openReceipt")}
                        </a>
                      </Button>
                    ) : (
                      "—"
                    )}
                  </Td>
                  <Td numeric label={t("amount")}>
                    <MoneyText value={p.amount} className={p.voided ? "line-through opacity-60" : ""} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <Pager
          total={data.total}
          pageSize={data.pageSize}
          page={page}
          labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
        />
      </Card>
    </>
  );
}
