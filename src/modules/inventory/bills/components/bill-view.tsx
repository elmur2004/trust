"use client";
/** One bill: what is printed on it, the receipts it charges for, what it did to each site, its scan and its void. */
import { FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { FileUpload, type Attachment } from "@/components/trust/file-upload";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { formatQty } from "@/lib/money";
import { attachScanAction } from "../actions";
import type { BillDetail } from "../repo";

export function BillView({ bill, canManage }: { bill: BillDetail; canManage: boolean }) {
  const t = useTranslations("supplierBills");
  const w = useTranslations(bill.credit ? "supplierBills.creditNote" : "supplierBills.bill");
  const router = useRouter();
  const save = useActionRunner();
  const [scan, setScan] = useState<Attachment[]>([]);
  const fact = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="text-ink-900">{value}</dd>
    </div>
  );
  return (
    <div className="space-y-6">
      {bill.voided ? (
        <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
          {w("voidedBecause", { reason: bill.voided.reason ?? "" })}
          {bill.voided.by ? ` — ${bill.voided.by}` : ""} · <DateText value={bill.voided.at} />
        </p>
      ) : null}
      <Card className="space-y-4">
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          {fact(w("number"), bill.number ? <bdi>{bill.number}</bdi> : "—")}
          {fact(w("date"), <DateText value={bill.date} />)}
          {fact(t("total"), <MoneyText value={bill.total} />)}
          {fact(w("distributed"), <MoneyText value={bill.distributed} />)}
          {fact(w("remaining"), <MoneyText value={bill.remaining} />)}
          {fact(t("recordedBy"), bill.createdBy ?? "—")}
          {bill.note ? <div className="col-span-full">{fact(t("note"), bill.note)}</div> : null}
        </dl>
        {bill.assetId ? (
          <Button asChild variant="secondary">
            <a href={`/api/media/${bill.assetId}`} target="_blank" rel="noreferrer">
              <FileText aria-hidden />
              {w("openScan")}
            </a>
          </Button>
        ) : canManage && !bill.voided ? (
          <div className="space-y-2">
            <FileUpload label={w("addScan")} kind="RECEIPT" documents value={scan} onChange={setScan} />
            <InlineError error={save.error} />
            {scan[0] ? (
              <Button
                type="button"
                loading={save.pending}
                onClick={() =>
                  save.run(
                    () => attachScanAction({ billId: bill.id, assetId: scan[0]!.id }),
                    () => (toast.success(t("scanSaved")), router.refresh()),
                    { inline: true },
                  )
                }
              >
                {t("saveScan")}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-ink-500">{w("noScan")}</p>
        )}
      </Card>

      {bill.lines.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-500">{w("noLines")}</p>
        </Card>
      ) : (
        <>
          <Card className="overflow-clip p-0 md:p-0">
            <h2 className="px-4 pt-4 pb-3 font-medium text-ink-900">{w("linesTitle")}</h2>
            <Table stack caption={w("linesTitle")}>
              <THead>
                <tr>
                  <Th>{t("material")}</Th>
                  <Th numeric>{t("qty")}</Th>
                  <Th>{t("site")}</Th>
                  <Th>{w("receivedOn")}</Th>
                  <Th numeric>{w("postedCost")}</Th>
                  <Th numeric>{w("amount")}</Th>
                  <Th numeric>{t("difference")}</Th>
                </tr>
              </THead>
              <TBody>
                {bill.lines.map((l) => (
                  <Tr key={l.lineId}>
                    <Td lead className="text-ink-900">
                      {l.material}
                    </Td>
                    <Td numeric label={t("qty")}>
                      <QtyText value={l.qty} unit={l.unit} />
                    </Td>
                    <Td className="text-sm" label={t("site")}>
                      {l.site.name}
                    </Td>
                    <Td label={w("receivedOn")}>
                      <DateText value={l.date} />
                    </Td>
                    <Td numeric label={w("postedCost")}>
                      <MoneyText value={l.costBefore} />
                      {l.returned ? (
                        <span className="block text-xs text-ink-500">
                          {t("netOfReturn", { qty: formatQty(l.returned.qty), unit: l.returned.unit })}
                        </span>
                      ) : null}
                    </Td>
                    <Td numeric label={w("amount")}>
                      <MoneyText value={l.amount} />
                    </Td>
                    <Td numeric label={t("difference")}>
                      <MoneyText value={l.adjustment} tone="inherit" />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
          <Card className="overflow-clip p-0 md:p-0">
            <div className="px-4 pt-4 pb-3">
              <h2 className="font-medium text-ink-900">{t("effects")}</h2>
              <p className="text-sm text-ink-500">{bill.voided ? w("effectsVoided") : w("effectsHint")}</p>
            </div>
            <Table stack caption={t("effects")}>
              <THead>
                <tr>
                  <Th>{t("site")}</Th>
                  <Th numeric>{t("costChange")}</Th>
                  <Th numeric>{t("storeChange")}</Th>
                </tr>
              </THead>
              <TBody>
                {bill.effects.map((e) => (
                  <Tr key={e.projectId}>
                    <Td lead>
                      <Link className="underline underline-offset-4" href={`/projects/${e.projectId}/store`}>
                        {e.site.name}
                      </Link>{" "}
                      <bdi dir="ltr" className="text-xs text-ink-500">
                        {e.site.code}
                      </bdi>
                    </Td>
                    <Td numeric label={t("costChange")}>
                      <MoneyText value={e.amount} tone="inherit" />
                    </Td>
                    <Td numeric label={t("storeChange")}>
                      <MoneyText value={e.store} tone="inherit" />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
