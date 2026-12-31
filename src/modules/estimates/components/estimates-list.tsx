"use client";
import { useOpenOnParam } from "@/components/shells/use-open-on-param";
import { FilePlus2, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Card } from "@/components/ui/skeleton";
import type { EstimateListRow } from "../repo";
import { NewEstimateForm, type NewEstimateStart } from "./new-estimate-form";
import { EstimateStatusChip } from "./status";

type L = { id: string; nameAr: string };

export function EstimatesList({
  page,
  pageNo,
  regions,
  templates,
  canEdit,
  canCreateClient,
  openNew,
}: {
  page: { rows: EstimateListRow[]; total: number; pageSize: number };
  pageNo: number;
  regions: L[];
  templates: { id: string; title: string }[];
  canEdit: boolean;
  canCreateClient: boolean;
  openNew?: NewEstimateStart;
}) {
  const t = useTranslations("estimates");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(!!openNew);
  useOpenOnParam("new", () => canEdit && setOpen(true));
  return (
    <>
      <FilterBar
        search={<SearchBox placeholder={t("list.search")} />}
        action={
          canEdit ? (
            <Button onClick={() => setOpen(true)}>
              <FilePlus2 aria-hidden />
              {t("new.title")}
            </Button>
          ) : null
        }
      >
        <SelectFilter
          param="status"
          label={t("list.status")}
          allLabel={t("list.allStatuses")}
          options={(
            ["DRAFT", "IN_REVIEW", "APPROVED_INTERNAL", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"] as const
          ).map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
        />
        <Button variant="secondary" asChild>
          <Link href="/estimates/templates">{t("templates.title")}</Link>
        </Button>
        {canEdit ? (
          <Button variant="secondary" asChild>
            <Link href="/estimates/import?as=estimate">
              <FileSpreadsheet aria-hidden />
              {t("actions.fromExcel")}
            </Link>
          </Button>
        ) : null}
      </FilterBar>
      <Card className="overflow-clip p-0 md:p-0">
        {page.rows.length === 0 ? (
          <ListEmpty ignore={["new", "template", "client", "copy"]}>
            <EmptyState title={t("list.empty")} body={t("list.emptyBody")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("list.title")}>
            <THead>
              <tr>
                <Th>{t("list.titleCol")}</Th>
                <Th>{t("list.client")}</Th>
                <Th>{t("list.status")}</Th>
                <Th numeric>{t("list.total")}</Th>
                <Th>{t("list.updated")}</Th>
              </tr>
            </THead>
            <TBody>
              {page.rows.map((r) => (
                <Tr key={r.id} data-testid={`estimate-row-${r.number}`}>
                  <Td lead>
                    <RowLink href={`/estimates/${r.id}/v/${r.versionNo}`}>
                      {r.title}
                      <span className="block text-xs font-normal text-ink-500">
                        <bdi dir="ltr">
                          {r.number} · v{r.versionNo}
                        </bdi>
                      </span>
                    </RowLink>
                  </Td>
                  <Td label={t("list.client")}>
                    {r.clientName ?? "—"}
                    <span className="block text-xs text-ink-500">{r.regionName}</span>
                  </Td>
                  <Td side>
                    <EstimateStatusChip status={r.status} />
                  </Td>
                  <Td numeric label={t("list.total")}>
                    <MoneyText value={r.grandTotal} />
                  </Td>
                  <Td className="text-ink-500 tabular" label={t("list.updated")}>
                    <DateText value={r.updatedAt} />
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
      <Dialog open={open} onOpenChange={setOpen}>
        {open ? (
          <DialogContent closeLabel={tc("close")}>
            <DialogTitle>{t("new.title")}</DialogTitle>
            <DialogDescription>{t("new.hint")}</DialogDescription>
            <div className="mt-6">
              <NewEstimateForm
                regions={regions}
                templates={templates}
                canCreateClient={canCreateClient}
                start={openNew}
              />
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
