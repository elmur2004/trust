"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { D } from "@/lib/money";
import type { ComparisonDto } from "../work-repo";

const TONE = {
  same: "neutral",
  qty: "info",
  price: "gold",
  both: "warning",
  new: "success",
  removed: "danger",
} as const;

/** What changed between two versions, line by line, and what it saves the client. */
export function CompareScreen({
  data,
  from,
  others,
}: {
  data: ComparisonDto | null;
  from: number | null;
  others: number[];
}) {
  const t = useTranslations("estimates.compare");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [all, setAll] = useState(false);
  if (!data)
    return (
      <Card>
        <EmptyState title={t("title")} body={t("single")} />
      </Card>
    );
  const same = data.rows.filter((r) => r.change === "same").length;
  const rows = all ? data.rows : data.rows.filter((r) => r.change !== "same");
  const s = data.savings;
  const total = D(s.total);
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]" aria-busy={pending || undefined}>
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <Field id="cmp-from" label={t("from")} className="w-40">
            <NativeSelect
              id="cmp-from"
              value={from ?? ""}
              onChange={(e) => start(() => router.replace(`?from=${e.target.value}`))}
            >
              {others.map((v) => (
                <option key={v} value={v}>
                  v{v}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {same ? (
            <label className="flex min-h-11 items-center gap-2 text-sm text-ink-700">
              <Checkbox checked={all} onChange={(e) => setAll(e.target.checked)} />
              {tc("showAll")} · {t("unchanged", { n: same })}
            </label>
          ) : null}
        </div>
        <Card className="overflow-clip p-0 md:p-0">
          {rows.length === 0 ? (
            <EmptyState title={t("none")} />
          ) : (
            <Table
              stack
              caption={t("title")}
              style={{ "--table-min": "58rem", "--stack-cols": 2 } as React.CSSProperties}
            >
              <THead>
                <tr className="[&>th]:px-3">
                  <Th>{t("line")}</Th>
                  <Th>{t("change")}</Th>
                  <Th numeric>{t("qtyBefore")}</Th>
                  <Th numeric>{t("qtyAfter")}</Th>
                  <Th numeric>{t("priceBefore")}</Th>
                  <Th numeric>{t("priceAfter")}</Th>
                  <Th numeric>{t("totalAfter")}</Th>
                  <Th numeric>{t("saving")}</Th>
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <Tr key={r.id} className="[&>td]:px-3" data-testid={`compare-${r.change}`}>
                    <Td lead>
                      <span className="text-ink-900">{r.description}</span>
                      <span className="block text-xs text-ink-500">
                        {r.section} · {r.unit}
                      </span>
                      {r.basis ? <span className="mt-0.5 block text-xs text-ink-700">{r.basis}</span> : null}
                    </Td>
                    <Td side>
                      <StatusChip tone={TONE[r.change]}>{t(`changes.${r.change}`)}</StatusChip>
                    </Td>
                    <Td numeric label={t("qtyBefore")}>
                      {r.before.qty === null ? "—" : <QtyText value={r.before.qty} />}
                    </Td>
                    <Td numeric label={t("qtyAfter")}>
                      {r.after.qty === null ? "—" : <QtyText value={r.after.qty} />}
                    </Td>
                    <Td numeric label={t("priceBefore")}>
                      {r.before.unitPrice === null ? "—" : <MoneyText value={r.before.unitPrice} currency={false} />}
                    </Td>
                    <Td numeric label={t("priceAfter")}>
                      {r.after.unitPrice === null ? "—" : <MoneyText value={r.after.unitPrice} currency={false} />}
                    </Td>
                    <Td numeric label={t("totalAfter")}>
                      {r.after.total === null ? "—" : <MoneyText value={r.after.total} currency={false} />}
                    </Td>
                    <Td numeric label={t("saving")} className="font-medium text-ink-900">
                      <MoneyText value={r.saving} currency={false} />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </div>
      <Card className="overflow-clip p-0 md:p-0 xl:sticky xl:top-20 xl:self-start">
        <SumList className="p-5" data-testid="savings">
          <SumRow label={t("before", { n: data.before.versionNo })}>
            <MoneyText value={data.before.grandTotal} />
          </SumRow>
          <SumRow label={t("after", { n: data.after.versionNo })}>
            <MoneyText value={data.after.grandTotal} />
          </SumRow>
          <SumRow label={t("works")} total>
            <MoneyText value={s.works} />
          </SumRow>
          <SumRow label={t("supervision")}>
            <MoneyText value={s.supervision} />
          </SumRow>
          {D(s.discount).isZero() ? null : (
            <SumRow label={t("discount")}>
              <MoneyText value={s.discount} />
            </SumRow>
          )}
          {D(s.tax).isZero() ? null : (
            <SumRow label={t("tax")}>
              <MoneyText value={s.tax} />
            </SumRow>
          )}
        </SumList>
        <div className="px-5 py-4 text-ink-950 bg-gold-gradient">
          <p className="text-sm font-medium">{total.isNegative() ? t("increase") : t("total")}</p>
          <p className="mt-1 font-display text-[min(1.5rem,7vw)] leading-8">
            <MoneyText value={total.abs()} tone="inherit" />
          </p>
        </div>
      </Card>
    </div>
  );
}
