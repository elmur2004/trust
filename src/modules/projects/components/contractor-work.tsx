"use client";
/** "What did each contractor do here?": accepted quantities per line and day, so a payment can be checked. */
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { D, formatRate, signedMoney } from "@/lib/money";
import type { ContractorWork } from "../work-repo";

export function ContractorWorkTables({ work }: { work: ContractorWork }) {
  const t = useTranslations("projects.contractors");
  return (
    <section aria-labelledby="work-title" className="space-y-3">
      <div>
        <h2 id="work-title" className="font-medium text-ink-900">
          {t("work")}
        </h2>
        <p className="text-sm text-ink-500">{work.length ? t("workHint") : t("noWork")}</p>
      </div>
      {work.map((w) => (
        <Card key={w.contractor.id} className="overflow-clip p-0 md:p-0">
          <h3 className="px-4 pt-3 pb-2 font-medium text-ink-900">{w.contractor.name}</h3>
          <Table stack caption={`${t("lineTotals")} — ${w.contractor.name}`}>
            <THead>
              <tr>
                <Th>{t("workLine")}</Th>
                <Th numeric>{t("qtyDone")}</Th>
                {w.rate ? <Th numeric>{t("workValue")}</Th> : null}
              </tr>
            </THead>
            <TBody>
              {w.lines.map((l) => (
                <Tr key={l.key}>
                  <Td lead>{l.label}</Td>
                  <Td numeric label={t("qtyDone")}>
                    <QtyText value={l.qty} unit={l.unit ?? undefined} />
                  </Td>
                  {w.rate ? (
                    <Td numeric label={t("workValue")}>
                      <MoneyText value={l.value!} />
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </TBody>
          </Table>
          {w.value !== null ? (
            <div className="border-t border-ink-100 px-4 py-3">
              <SumList>
                <SumRow label={`${t("workValue")} (${t("atRate", { rate: formatRate(w.rate!) })})`}>
                  <MoneyText value={w.value} />
                </SumRow>
                {w.heldPct ? (
                  <SumRow
                    label={
                      <>
                        {t("retentionOf", { pct: w.heldPct })}
                        {D(w.held!).isZero() ? <span className="block text-xs">{t("released")}</span> : null}
                      </>
                    }
                  >
                    <MoneyText value={signedMoney(w.held!, -1).toFixed(2)} />
                  </SumRow>
                ) : null}
                <SumRow label={t("paid")}>
                  <MoneyText value={w.paid!} />
                </SumRow>
                {D(w.difference!).isNegative() ? (
                  // with some of the value held back, what is due now is less than the work is worth
                  <SumRow label={t(D(w.held ?? "0").isZero() ? "overpaid" : "overpaidDue")} strong>
                    <MoneyText value={signedMoney(w.difference!, -1).toFixed(2)} />
                  </SumRow>
                ) : (
                  <SumRow label={t(w.heldPct ? "due" : "difference")} strong>
                    <MoneyText value={w.difference!} />
                  </SumRow>
                )}
              </SumList>
            </div>
          ) : w.perUnit && w.paid !== null ? (
            <p className="border-t border-ink-100 px-4 py-3 text-sm text-ink-500">{t("mixedUnits")}</p>
          ) : null}
          <details className="border-t border-ink-100">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm text-ink-700">
              {t("dailyLog", { n: w.rows.length })}
            </summary>
            <Table stack caption={`${t("dailyLogTitle")} — ${w.contractor.name}`}>
              <THead>
                <tr>
                  <Th>{t("workDate")}</Th>
                  <Th>{t("workLine")}</Th>
                  <Th numeric>{t("qtyDone")}</Th>
                  <Th numeric>{t("workers")}</Th>
                  <Th>{t("fromReport")}</Th>
                </tr>
              </THead>
              <TBody>
                {w.rows.map((r) => (
                  <Tr key={r.id}>
                    <Td className="tabular" lead>
                      <DateText value={r.workDate} />
                    </Td>
                    <Td label={t("workLine")}>{r.label}</Td>
                    <Td numeric label={t("qtyDone")}>
                      {r.qty ? <QtyText value={r.qty} unit={r.unit ?? undefined} /> : "—"}
                    </Td>
                    <Td numeric className="tabular" label={t("workers")}>
                      {r.workers ?? "—"}
                    </Td>
                    <Td label={t("fromReport")}>
                      {r.report ? (
                        <Link
                          href={`/reports/${r.report.id}`}
                          className="tap-area underline decoration-ink-300 underline-offset-4"
                        >
                          {r.report.author}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </details>
        </Card>
      ))}
    </section>
  );
}
