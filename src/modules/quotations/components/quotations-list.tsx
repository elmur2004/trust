"use client";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter } from "@/components/trust/url-filters";
import { Card } from "@/components/ui/skeleton";
import { QuotationStatusChip } from "./status";

export function QuotationsList({
  page,
  pageNo,
}: {
  page: {
    rows: {
      id: string;
      number: string;
      status: string;
      total: string;
      createdAt: string;
      validUntil: string | null;
      client: { id: string; name: string };
    }[];
    total: number;
    pageSize: number;
  };
  pageNo: number;
}) {
  const t = useTranslations("quotations");
  const tc = useTranslations("common");
  const locale = useLocale();
  const df = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "medium",
    timeZone: "Africa/Cairo",
  });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("search")} />
        <SelectFilter
          param="status"
          label={t("statusLabel")}
          allLabel={t("allStatuses")}
          options={(["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED", "INVOICED"] as const).map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
        />
      </div>
      <Card className="overflow-hidden p-0 md:p-0">
        {page.rows.length === 0 ? (
          <EmptyState title={t("empty")} body={t("emptyBody")} />
        ) : (
          <Table caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("number")}</Th>
                <Th>{t("client")}</Th>
                <Th>{t("statusLabel")}</Th>
                <Th numeric>{t("total")}</Th>
                <Th>{tc("date")}</Th>
              </tr>
            </THead>
            <TBody>
              {page.rows.map((q) => (
                <Tr key={q.id}>
                  <Td>
                    <Link href={`/quotations/${q.id}`} className="font-medium text-ink-900 hover:underline">
                      <bdi dir="ltr">{q.number}</bdi>
                    </Link>
                  </Td>
                  <Td>
                    <Link href={`/clients/${q.client.id}`} className="hover:underline">
                      {q.client.name}
                    </Link>
                  </Td>
                  <Td>
                    <QuotationStatusChip status={q.status} />
                  </Td>
                  <Td numeric>
                    <MoneyText value={q.total} />
                  </Td>
                  <Td className="text-ink-500 tabular">{df.format(new Date(q.createdAt))}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <Pager
          page={pageNo}
          total={page.total}
          pageSize={page.pageSize}
          labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
        />
      </Card>
    </>
  );
}
