"use client";
/** /finance/bills: the bills and credit notes, the receipts waiting for a bill and the returns waiting for a note. */
import { FileText, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { FilterBar, ListEmpty, Pager, SelectFilter } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { D } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { BillRow, ReceiptRow } from "../repo";
import { VoidBillButton } from "./void-bill";

interface Choice {
  id: string;
  name: string;
  code?: string;
}

export interface FilterChoices {
  suppliers: Choice[];
  sites: Choice[];
  /** "YYYY-MM", newest first. */
  months: string[];
}

/** "ديسمبر 2026" from "2026-12". */
export const monthName = (m: string) =>
  new Intl.DateTimeFormat("ar-EG-u-nu-latn", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${m}-01T00:00:00Z`),
  );

export type BillsTab = "bills" | "receipts" | "returns";

export function BillsScreen({
  tab,
  bills,
  receipts,
  waiting,
  page,
  choices,
  query,
  canManage,
}: {
  tab: BillsTab;
  bills: { rows: BillRow[]; total: number; pageSize: number } | null;
  receipts: { rows: ReceiptRow[]; total: number; pageSize: number } | null;
  /** How many receipts have no bill and how many returns no credit note, under the same filters. */
  waiting: { receipts: number; returns: number };
  page: number;
  choices: FilterChoices;
  /** The filters as a query string, kept when changing tab. */
  query: string;
  canManage: boolean;
}) {
  const t = useTranslations("supplierBills");
  const tc = useTranslations("common");
  const list = tab === "bills" ? bills! : receipts!;
  const tabs = [
    { id: "bills", label: t("tabBills"), href: `/finance/bills${query ? `?${query}` : ""}` },
    { id: "receipts", label: t("tabReceipts"), href: `/finance/bills?tab=receipts${query ? `&${query}` : ""}` },
    { id: "returns", label: t("tabReturns"), href: `/finance/bills?tab=returns${query ? `&${query}` : ""}` },
  ] as const;
  return (
    <>
      <nav aria-label={t("tabsLabel")} className="mb-4 flex gap-1 overflow-x-auto border-b border-ink-200">
        {tabs.map((x) => (
          <Link
            key={x.id}
            href={x.href}
            aria-current={x.id === tab ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500",
              x.id === tab
                ? "border-ink-950 font-medium text-ink-900"
                : "border-transparent text-ink-500 hover:text-ink-900",
            )}
          >
            {x.label}
            {x.id !== "bills" ? (
              <span className="rounded-full bg-ink-100 px-2 text-xs text-ink-700 tabular">{waiting[x.id]}</span>
            ) : null}
          </Link>
        ))}
      </nav>
      <FilterBar>
        <SelectFilter
          param="supplier"
          label={t("supplier")}
          allLabel={t("allSuppliers")}
          options={choices.suppliers.map((s) => ({ value: s.id, label: s.name }))}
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
      <Card className="overflow-clip p-0 md:p-0">
        {list.rows.length === 0 ? (
          <ListEmpty ignore={["tab"]}>
            <EmptyState
              title={tab === "bills" ? t("empty") : tab === "receipts" ? t("emptyReceipts") : t("emptyReturns")}
              body={tab === "bills" ? t("emptyBody") : undefined}
            />
          </ListEmpty>
        ) : tab === "bills" ? (
          <BillsTable rows={bills!.rows} canManage={canManage} />
        ) : (
          <ReceiptsTable rows={receipts!.rows} credit={tab === "returns"} canManage={canManage} />
        )}
        <Pager
          total={list.total}
          pageSize={list.pageSize}
          page={page}
          labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
        />
      </Card>
    </>
  );
}

function BillsTable({ rows, canManage }: { rows: BillRow[]; canManage: boolean }) {
  const t = useTranslations("supplierBills");
  const tc = useTranslations("common");
  return (
    <Table stack caption={t("tabBills")}>
      <THead>
        <tr>
          <Th>{t("supplier")}</Th>
          <Th>{t("date")}</Th>
          <Th>{t("number")}</Th>
          <Th numeric>{t("total")}</Th>
          <Th numeric>{t("distributed")}</Th>
          <Th>{t("sites")}</Th>
          <Th>{t("scan")}</Th>
          <Th>
            <span className="sr-only">{tc("actions")}</span>
          </Th>
        </tr>
      </THead>
      <TBody>
        {rows.map((b) => {
          const name = b.number ? `${b.supplier.name} — ${b.number}` : b.supplier.name;
          return (
            <Tr key={b.id}>
              <Td lead>
                <RowLink href={`/finance/bills/${b.id}`}>{b.supplier.name}</RowLink>
                {b.credit ? (
                  <StatusChip tone="info" className="ms-2">
                    {t("creditNote.one")}
                  </StatusChip>
                ) : null}
                {b.voided ? (
                  <StatusChip tone="neutral" className="ms-2">
                    {t("voided")}
                  </StatusChip>
                ) : null}
              </Td>
              <Td label={t("date")}>
                <DateText value={b.date} />
              </Td>
              <Td label={t("number")}>{b.number ? <bdi>{b.number}</bdi> : "—"}</Td>
              <Td numeric label={t("total")}>
                <MoneyText
                  value={b.credit ? D(b.total).neg() : b.total}
                  className={b.voided ? "line-through opacity-60" : ""}
                />
              </Td>
              <Td numeric label={t("distributed")}>
                <MoneyText value={b.distributed} />
              </Td>
              <Td className="text-sm" label={t("sites")}>
                {b.sites.length
                  ? b.sites.map((s) => (
                      <span key={s.id} className="block">
                        {s.name}
                      </span>
                    ))
                  : "—"}
              </Td>
              <Td label={t("scan")}>
                {b.assetId ? (
                  <Button asChild size="sm" variant="ghost">
                    <a href={`/api/media/${b.assetId}`} target="_blank" rel="noreferrer">
                      <FileText aria-hidden />
                      {t("openScan")}
                    </a>
                  </Button>
                ) : (
                  "—"
                )}
              </Td>
              <Td>{canManage && !b.voided ? <VoidBillButton billId={b.id} credit={b.credit} name={name} /> : null}</Td>
            </Tr>
          );
        })}
      </TBody>
    </Table>
  );
}

function ReceiptsTable({ rows, credit, canManage }: { rows: ReceiptRow[]; credit: boolean; canManage: boolean }) {
  const t = useTranslations("supplierBills");
  const w = useTranslations(credit ? "supplierBills.creditNote" : "supplierBills.bill");
  return (
    <Table stack caption={credit ? t("tabReturns") : t("tabReceipts")}>
      <THead>
        <tr>
          <Th>{t("material")}</Th>
          <Th>{t("supplier")}</Th>
          <Th numeric>{t("qty")}</Th>
          <Th>{t("site")}</Th>
          <Th>{w("receivedOn")}</Th>
          <Th numeric>{w("postedCost")}</Th>
          <Th>
            <span className="sr-only">{w("billIt")}</span>
          </Th>
        </tr>
      </THead>
      <TBody>
        {rows.map((r) => (
          <Tr key={r.id}>
            <Td lead className="text-ink-900">
              {r.material}
            </Td>
            <Td label={t("supplier")}>{r.supplier.name}</Td>
            <Td numeric label={t("qty")}>
              <QtyText value={r.qty} unit={r.unit} />
            </Td>
            <Td className="text-sm" label={t("site")}>
              <Link className="underline underline-offset-4" href={`/projects/${r.site.id}/store`}>
                {r.site.name}
              </Link>
            </Td>
            <Td label={w("receivedOn")}>
              <DateText value={r.date} />
            </Td>
            <Td numeric label={w("postedCost")}>
              <MoneyText value={r.cost} />
            </Td>
            <Td>
              {canManage ? (
                <Button asChild size="sm" variant="secondary">
                  <Link
                    href={`/finance/bills/new?supplier=${r.supplier.id}&receipt=${r.id}${credit ? "&credit=1" : ""}`}
                    aria-label={`${w("billIt")}: ${r.material}`}
                  >
                    <Plus aria-hidden />
                    {w("billIt")}
                  </Link>
                </Button>
              ) : null}
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}
