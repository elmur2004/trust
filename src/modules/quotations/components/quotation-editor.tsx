"use client";
import { Check, Copy, Plus, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { HeroKpiCard } from "@/components/trust/kpi-card";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { PdfButton } from "@/components/trust/pdf-open";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { dmy } from "@/lib/time";
import {
  addQuotationLineAction,
  deleteQuotationLineAction,
  duplicateQuotationAction,
  quotationDecisionAction,
  sendQuotationAction,
  updateQuotationHeaderAction,
  updateQuotationLineAction,
} from "../actions";
import type { QuotationDto } from "../repo";
import { QuotationStatusChip } from "./status";

type Svc = { id: string; nameAr: string; defaultPrice: string; isFree: boolean; basis: string };

export function QuotationEditor({
  initial,
  services,
  replacesId,
  canInvoice,
}: {
  initial: QuotationDto;
  services: Svc[];
  replacesId: string | null;
  canInvoice: boolean;
}) {
  const t = useTranslations("quotations");
  const tc = useTranslations("common");
  const router = useRouter();
  const errorText = useErrorText();
  const [q, setQ] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setQ(initial);
  }
  const [busy, setBusy] = useState(false);
  const [dlg, setDlg] = useState<"decision" | null>(null);
  const draft = q.status === "DRAFT";

  const mutate = async <R,>(fn: () => Promise<ActionResult<R>>, onOk?: (r: R) => void) => {
    setBusy(true);
    try {
      const r = await fn();
      if (!r.ok) {
        toast.error(errorText(r));
        return;
      }
      const d = r.data as unknown;
      if (d && typeof d === "object" && "lines" in d) setQ(d as QuotationDto);
      else if (d && typeof d === "object" && "quotation" in d && (d as { quotation: QuotationDto | null }).quotation)
        setQ((d as { quotation: QuotationDto }).quotation);
      onOk?.(r.data);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-ink-500">
            <Link href="/quotations" className="tap-area hover:underline">
              {t("title")}
            </Link>
          </p>
          <h1 className="mt-1 font-display text-2xl text-ink-900">
            <bdi dir="ltr">{q.number}</bdi>
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
            <QuotationStatusChip status={q.status} />
            <Link href={`/clients/${q.client.id}`} className="tap-area hover:underline">
              {q.client.name}
            </Link>
            {q.validUntil ? <span className="tabular">· {t("validUntil", { date: dmy(q.validUntil) })}</span> : null}
            {q.replacedBy ? (
              <Link href={`/quotations/${q.replacedBy.id}`} className="text-gold-700 underline">
                {t("replacedBy", { number: q.replacedBy.number })}
              </Link>
            ) : null}
          </div>
          {replacesId && draft ? <p className="mt-2 text-sm text-warning-700">{t("willReplace")}</p> : null}
          {q.rejectReason ? <p className="mt-2 text-sm text-danger-600">{q.rejectReason}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <PdfButton url={`/api/pdf/quotation/${q.id}`} label={t("pdf")} />
          {draft ? (
            <Button
              loading={busy}
              onClick={() =>
                mutate(
                  () => sendQuotationAction({ quotationId: q.id, replacesId }),
                  () => toast.success(t("sent")),
                )
              }
            >
              <Send aria-hidden className="rtl:-scale-x-100" />
              {t("send")}
            </Button>
          ) : null}
          {q.status === "SENT" ? <Button onClick={() => setDlg("decision")}>{t("decision")}</Button> : null}
          {q.status !== "DRAFT" ? (
            <Button
              variant="secondary"
              loading={busy}
              onClick={() =>
                mutate(
                  () => duplicateQuotationAction({ quotationId: q.id }),
                  (r) => router.push(`/quotations/${r.quotationId}${r.replaces ? `?replaces=${r.replaces}` : ""}`),
                )
              }
            >
              <Copy aria-hidden />
              {t("duplicate")}
            </Button>
          ) : null}
          {q.invoices.map((inv) => (
            <Button key={inv.id} variant="secondary" asChild>
              <Link href={`/finance/invoices/${inv.id}`}>{inv.number ?? t("draftInvoice")}</Link>
            </Button>
          ))}
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <Card className="overflow-clip p-0 md:p-0">
            <Table stack caption={t("lines")}>
              <THead>
                <tr>
                  <Th>{t("description")}</Th>
                  <Th numeric>{t("qty")}</Th>
                  <Th numeric>{t("unitPrice")}</Th>
                  <Th numeric>{t("total")}</Th>
                  {draft ? (
                    <Th>
                      <span className="sr-only">{tc("actions")}</span>
                    </Th>
                  ) : null}
                </tr>
              </THead>
              <TBody>
                {q.lines.map((l) => (
                  <Tr key={`${l.id}-${l.qty}-${l.unitPrice}`} data-testid="quotation-line">
                    <Td lead>{l.description}</Td>
                    <Td numeric label={t("qty")}>
                      {draft ? (
                        <Input
                          aria-label={`${t("qty")} — ${l.description}`}
                          defaultValue={l.qty}
                          inputMode="decimal"
                          dir="ltr"
                          className="h-9 w-24 px-2 text-end tabular"
                          onBlur={(e) => {
                            const v = normalizeNumberInput(e.target.value);
                            if (v && v !== l.qty)
                              mutate(() => updateQuotationLineAction({ lineId: l.id, quotationId: q.id, qty: v }));
                          }}
                        />
                      ) : (
                        <QtyText value={l.qty} />
                      )}
                    </Td>
                    <Td numeric label={t("unitPrice")}>
                      {draft ? (
                        <Input
                          aria-label={`${t("unitPrice")} — ${l.description}`}
                          defaultValue={l.unitPrice}
                          inputMode="decimal"
                          dir="ltr"
                          className="h-9 w-28 px-2 text-end tabular"
                          onBlur={(e) => {
                            const v = normalizeNumberInput(e.target.value);
                            if (v && v !== l.unitPrice)
                              mutate(() =>
                                updateQuotationLineAction({ lineId: l.id, quotationId: q.id, unitPrice: v }),
                              );
                          }}
                        />
                      ) : (
                        <MoneyText value={l.unitPrice} currency={false} />
                      )}
                    </Td>
                    <Td numeric className="font-medium text-ink-900" label={t("total")}>
                      <MoneyText value={l.lineTotal} />
                    </Td>
                    {draft ? (
                      <Td className="text-end">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${tc("remove")} — ${l.description}`}
                          onClick={() => mutate(() => deleteQuotationLineAction({ lineId: l.id, quotationId: q.id }))}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </TBody>
            </Table>
            {draft ? (
              <AddLine quotationId={q.id} services={services} onAdd={(fn, ok) => void mutate(fn, ok)} busy={busy} />
            ) : null}
          </Card>
          {draft ? (
            <HeaderForm q={q} busy={busy} onSave={(fn) => mutate(fn, () => toast.success(tc("saved")))} />
          ) : null}
        </div>
        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <HeroKpiCard label={t("total")} value={<MoneyText value={q.total} />} />
          <Card>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-500">{t("subtotal")}</dt>
                <dd>
                  <MoneyText value={q.subtotal} />
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-500">{t("discount")}</dt>
                <dd>
                  <MoneyText value={q.discount} />
                </dd>
              </div>
              {q.discountReason ? <p className="text-xs text-ink-500">{q.discountReason}</p> : null}
            </dl>
          </Card>
        </aside>
      </div>
      <Dialog open={dlg === "decision"} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg === "decision" ? (
          <DecisionDialog
            onSubmit={(decision, reason) =>
              mutate(
                () => quotationDecisionAction({ quotationId: q.id, decision, reason }),
                (r) => {
                  setDlg(null);
                  toast.success(t(decision === "ACCEPTED" ? "accepted" : "rejected"));
                  if (r.invoiceId && canInvoice) router.push(`/finance/invoices/${r.invoiceId}`);
                },
              )
            }
            busy={busy}
          />
        ) : null}
      </Dialog>
    </>
  );
}

function AddLine({
  quotationId,
  services,
  onAdd,
  busy,
}: {
  quotationId: string;
  services: Svc[];
  onAdd: (fn: () => Promise<ActionResult<unknown>>, onOk: () => void) => void;
  busy: boolean;
}) {
  const t = useTranslations("quotations");
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  return (
    <form
      className="flex flex-wrap items-end gap-2 border-t border-ink-200 bg-surface-2 px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const qty = normalizeNumberInput(String(f.get("qty") ?? "1")) || "1";
        const price = normalizeNumberInput(String(f.get("price") ?? ""));
        const desc = String(f.get("desc") ?? "");
        const form = e.currentTarget;
        onAdd(
          () =>
            addQuotationLineAction({
              quotationId,
              serviceId: serviceId || null,
              description: desc,
              qty,
              ...(price ? { unitPrice: price } : {}),
            }),
          () => form.reset(),
        );
      }}
    >
      <Field id="ql-service" label={t("service")} className="min-w-48 flex-1">
        <NativeSelect id="ql-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nameAr}
            </option>
          ))}
          <option value="">{t("customLine")}</option>
        </NativeSelect>
      </Field>
      {!serviceId ? (
        <Field id="ql-desc" label={t("description")} className="min-w-48 flex-1">
          <Input id="ql-desc" name="desc" required />
        </Field>
      ) : null}
      <Field id="ql-qty" label={t("qty")}>
        <Input
          id="ql-qty"
          name="qty"
          defaultValue="1"
          inputMode="decimal"
          dir="ltr"
          className="w-24 text-start tabular"
        />
      </Field>
      <Field id="ql-price" label={t("unitPrice")}>
        <Input
          id="ql-price"
          name="price"
          inputMode="decimal"
          dir="ltr"
          className="w-28 text-start tabular"
          placeholder={services.find((s) => s.id === serviceId)?.defaultPrice}
          required={!serviceId}
        />
      </Field>
      <Button type="submit" variant="secondary" loading={busy}>
        <Plus aria-hidden />
        {t("addLine")}
      </Button>
    </form>
  );
}

function HeaderForm({
  q,
  busy,
  onSave,
}: {
  q: QuotationDto;
  busy: boolean;
  onSave: (fn: () => Promise<ActionResult<unknown>>) => void;
}) {
  const t = useTranslations("quotations");
  const tc = useTranslations("common");
  return (
    <Card>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          onSave(() =>
            updateQuotationHeaderAction({
              quotationId: q.id,
              expectedRevision: q.editRevision,
              discount: normalizeNumberInput(s("discount")) || "0",
              discountReason: s("discountReason"),
              validUntil: s("validUntil"),
              terms: s("terms"),
            }),
          );
        }}
      >
        <Field id="qh-discount" label={t("discount")}>
          <Input
            id="qh-discount"
            name="discount"
            defaultValue={q.discount}
            inputMode="decimal"
            dir="ltr"
            className="text-start tabular"
          />
        </Field>
        <Field id="qh-reason" label={t("discountReason")}>
          <Input id="qh-reason" name="discountReason" defaultValue={q.discountReason ?? ""} />
        </Field>
        <Field id="qh-valid" label={t("validUntilLabel")}>
          <DateInput id="qh-valid" name="validUntil" defaultValue={q.validUntil ?? ""} />
        </Field>
        <Field id="qh-terms" label={t("terms")} className="sm:col-span-2">
          <Textarea id="qh-terms" name="terms" defaultValue={q.terms ?? ""} />
        </Field>
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" loading={busy}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function DecisionDialog({
  onSubmit,
  busy,
}: {
  onSubmit: (d: "ACCEPTED" | "REJECTED", reason: string) => void;
  busy: boolean;
}) {
  const t = useTranslations("quotations");
  const tc = useTranslations("common");
  const [d, setD] = useState<"ACCEPTED" | "REJECTED">("ACCEPTED");
  const [err] = useState<string | null>(null);
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("decision")}</DialogTitle>
      <DialogDescription>{t("decisionHint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(d, String(new FormData(e.currentTarget).get("reason") ?? ""));
        }}
      >
        <div className="flex gap-2">
          <Button type="button" variant={d === "ACCEPTED" ? "primary" : "secondary"} onClick={() => setD("ACCEPTED")}>
            <Check aria-hidden />
            {t("accept")}
          </Button>
          <Button type="button" variant={d === "REJECTED" ? "danger" : "secondary"} onClick={() => setD("REJECTED")}>
            <X aria-hidden />
            {t("reject")}
          </Button>
        </div>
        {d === "REJECTED" ? (
          <Field id="qd-reason" label={tc("reason")}>
            <Textarea id="qd-reason" name="reason" required minLength={3} />
          </Field>
        ) : null}
        <InlineError error={err} />
        <div className="flex justify-end">
          <Button type="submit" loading={busy}>
            {d === "REJECTED" ? tc("recordRejected") : tc("recordAccepted")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
