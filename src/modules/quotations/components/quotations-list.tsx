"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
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
  return (
    <>
      <FilterBar search={<SearchBox placeholder={t("search")} />}>
        <SelectFilter
          param="status"
          label={t("statusLabel")}
          allLabel={t("allStatuses")}
          options={(["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED", "INVOICED"] as const).map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
        />
      </FilterBar>
      <Card className="overflow-clip p-0 md:p-0">
        {page.rows.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("empty")} body={t("emptyBody")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("title")}>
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
                  <Td lead>
                    <RowLink href={`/quotations/${q.id}`}>
                      <bdi dir="ltr">{q.number}</bdi>
                    </RowLink>
                  </Td>
                  <Td label={t("client")}>
                    <Link href={`/clients/${q.client.id}`} className="hover:underline">
                      {q.client.name}
                    </Link>
                  </Td>
                  <Td side>
                    <QuotationStatusChip status={q.status} />
                  </Td>
                  <Td numeric label={t("total")}>
                    <MoneyText value={q.total} />
                  </Td>
                  <Td className="text-ink-500 tabular" label={tc("date")}>
                    <DateText value={q.createdAt} />
                  </Td>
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
