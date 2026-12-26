"use client";
import { Ban, Check, Copy, Plus, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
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
import { ReinvoiceButton } from "@/modules/finance/components/reinvoice";
import {
  addQuotationLineAction,
  deleteQuotationLineAction,
  discardQuotationAction,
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
  canInvoice,
  canManageFinance,
}: {
  initial: QuotationDto;
  services: Svc[];
  canInvoice: boolean;
  /** finance.manage: a voided invoice can be made again. */
  canManageFinance: boolean;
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
  const [ask, confirmDialog] = useConfirm();
  const original = q.versionOf;
  // what happened to the original since this draft was made (nothing, while it is still only sent)
  const originalNote =
    !draft || !original || original.status === "SENT"
      ? null
      : original.replacedBy
        ? t("originalReplaced", { number: original.replacedBy.number })
        : original.status === "ACCEPTED" || original.status === "INVOICED"
          ? t("originalAccepted")
          : original.status === "EXPIRED"
            ? t("originalExpired")
            : t("originalRejected");

  // what is typed and not saved yet: a field saves when left, and sending saves whatever is still unsaved
  const [typed, setTyped] = useState<Record<string, string>>({});
  const saved = headerValues(q);
  const [header, setHeader] = useState(saved);
  const [headerSeen, setHeaderSeen] = useState(saved);
  if (JSON.stringify(headerSeen) !== JSON.stringify(saved)) {
    setHeaderSeen(saved);
    setHeader(saved);
  }
  const addForm = useRef<HTMLFormElement>(null);

  /** The new value of a line field, when what is typed differs from what is saved. */
  const pendingLine = (l: QuotationDto["lines"][number], field: "qty" | "unitPrice") => {
    const v = normalizeNumberInput(typed[`${l.id}.${field}`] ?? "");
    return v && v !== l[field] ? v : null;
  };
  const saveLine = (lineId: string, field: "qty" | "unitPrice", value: string) =>
    updateQuotationLineAction({ lineId, quotationId: q.id, [field]: value });
  const saveHeader = (expectedRevision: number) =>
    updateQuotationHeaderAction({
      quotationId: q.id,
      expectedRevision,
      discount: normalizeNumberInput(header.discount) || "0",
      discountReason: header.discountReason,
      validUntil: header.validUntil,
      terms: header.terms,
    });

  /** Sending freezes what is on the screen: save it all first, and send nothing if a save is refused. */
  const saveThenSend = async () => {
    let revision = q.editRevision;
    for (const l of q.lines)
      for (const field of ["qty", "unitPrice"] as const) {
        const value = pendingLine(l, field);
        if (!value) continue;
        const r = await saveLine(l.id, field, value);
        if (!r.ok) return r;
        revision = r.data?.editRevision ?? revision;
      }
    if (JSON.stringify(header) !== JSON.stringify(saved)) {
      const r = await saveHeader(revision);
      if (!r.ok) return r;
    }
    return sendQuotationAction({ quotationId: q.id });
  };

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

  const forget = (key: string) => setTyped((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== key)));

  const send = async () => {
    // the client may already hold a live offer: sending this one as well has to be meant
    const second = !!original?.replacedBy || original?.status === "ACCEPTED" || original?.status === "INVOICED";
    if (
      second &&
      !(await ask({ title: t("sendSeparate.title"), body: originalNote!, action: t("sendSeparate.action") }))
    )
      return;
    // a line typed in the add row is not part of the quotation yet
    const adding = addForm.current ? new FormData(addForm.current) : null;
    if (adding && (String(adding.get("desc") ?? "").trim() || String(adding.get("price") ?? "").trim())) {
      toast.error(t("addPending"));
      return;
    }
    await mutate(saveThenSend, () => toast.success(t("sent")));
  };
  const discard = async () => {
    const ok = await ask({
      title: t("discardTitle", { number: q.number }),
      body: t("discardBody"),
      action: t("discard"),
      danger: true,
    });
    if (ok)
      await mutate(
        () => discardQuotationAction({ quotationId: q.id }),
        () => toast.success(t("discarded")),
      );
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
            <QuotationStatusChip status={q.displayStatus} />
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
          {original ? (
            <p className="mt-2 text-sm text-ink-500">
              <Link href={`/quotations/${original.id}`} className="tap-area underline">
                {t("versionOf", { number: original.number })}
              </Link>
            </p>
          ) : null}
          {draft && original?.status === "SENT" ? (
            <p className="mt-1 text-sm text-warning-700">{t("willReplace")}</p>
          ) : null}
          {originalNote ? (
            <p role="status" className="mt-1 text-sm text-warning-700">
              {originalNote}
            </p>
          ) : null}
          {q.rejectReason ? <p className="mt-2 text-sm text-danger-600">{q.rejectReason}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <PdfButton url={`/api/pdf/quotation/${q.id}`} label={t("pdf")} />
          {draft ? (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => void discard()}>
                <Ban aria-hidden />
                {t("discard")}
              </Button>
              <Button loading={busy} onClick={() => void send()}>
                <Send aria-hidden className="rtl:-scale-x-100" />
                {t("send")}
              </Button>
            </>
          ) : null}
          {q.status === "SENT" ? <Button onClick={() => setDlg("decision")}>{t("decision")}</Button> : null}
          {!draft && q.status !== "CANCELLED" ? (
            <Button
              variant="secondary"
              loading={busy}
              onClick={() =>
                mutate(
                  () => duplicateQuotationAction({ quotationId: q.id }),
                  (r) => router.push(`/quotations/${r.quotationId}`),
                )
              }
            >
              <Copy aria-hidden />
              {t("duplicate")}
            </Button>
          ) : null}
          {canManageFinance && q.status === "INVOICED" && q.invoices.every((i) => i.status === "VOID") ? (
            <ReinvoiceButton quotationId={q.id} />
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
                  <Tr key={l.id} data-testid="quotation-line">
                    <Td lead>{l.description}</Td>
                    <Td numeric label={t("qty")}>
                      {draft ? (
                        <span className="inline-flex items-center gap-2">
                          <Input
                            aria-label={`${t("qty")} (${t(`unit.${l.basis}`)}) — ${l.description}`}
                            value={typed[`${l.id}.qty`] ?? l.qty}
                            inputMode="decimal"
                            dir="ltr"
                            className="h-9 w-24 px-2 text-end tabular"
                            onChange={(e) => setTyped((m) => ({ ...m, [`${l.id}.qty`]: e.target.value }))}
                            onBlur={() => {
                              const v = pendingLine(l, "qty");
                              if (v)
                                mutate(
                                  () => saveLine(l.id, "qty", v),
                                  () => forget(`${l.id}.qty`),
                                );
                            }}
                          />
                          <span className="min-w-10 text-start text-ink-500">{t(`unit.${l.basis}`)}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <QtyText value={l.qty} />
                          <span className="text-ink-500">{t(`unit.${l.basis}`)}</span>
                        </span>
                      )}
                    </Td>
                    <Td numeric label={t("unitPrice")}>
                      {draft ? (
                        <Input
                          aria-label={`${t("unitPrice")} — ${l.description}`}
                          value={typed[`${l.id}.unitPrice`] ?? l.unitPrice}
                          inputMode="decimal"
                          dir="ltr"
                          className="h-9 w-28 px-2 text-end tabular"
                          onChange={(e) => setTyped((m) => ({ ...m, [`${l.id}.unitPrice`]: e.target.value }))}
                          onBlur={() => {
                            const v = pendingLine(l, "unitPrice");
                            if (v)
                              mutate(
                                () => saveLine(l.id, "unitPrice", v),
                                () => forget(`${l.id}.unitPrice`),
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
              <AddLine
                formRef={addForm}
                quotationId={q.id}
                services={services}
                onAdd={(fn, ok) => void mutate(fn, ok)}
                busy={busy}
              />
            ) : null}
          </Card>
          {draft ? (
            <HeaderForm
              value={header}
              onChange={setHeader}
              busy={busy}
              onSubmit={() =>
                mutate(
                  () => saveHeader(q.editRevision),
                  () => toast.success(tc("saved")),
                )
              }
            />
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
  formRef,
  quotationId,
  services,
  onAdd,
  busy,
}: {
  formRef: React.Ref<HTMLFormElement>;
  quotationId: string;
  services: Svc[];
  onAdd: (fn: () => Promise<ActionResult<unknown>>, onOk: () => void) => void;
  busy: boolean;
}) {
  const t = useTranslations("quotations");
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const unit = t(`unit.${services.find((s) => s.id === serviceId)?.basis ?? "FIXED"}`);
  return (
    <form
      ref={formRef}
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
      <Field id="ql-qty" label={`${t("qty")} (${unit})`}>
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

const headerValues = (q: QuotationDto) => ({
  discount: q.discount,
  discountReason: q.discountReason ?? "",
  validUntil: q.validUntil ?? "",
  terms: q.terms ?? "",
});
type HeaderValues = ReturnType<typeof headerValues>;

function HeaderForm({
  value,
  onChange,
  busy,
  onSubmit,
}: {
  value: HeaderValues;
  onChange: (next: HeaderValues) => void;
  busy: boolean;
  onSubmit: () => void;
}) {
  const t = useTranslations("quotations");
  const tc = useTranslations("common");
  const set = (patch: Partial<HeaderValues>) => onChange({ ...value, ...patch });
  return (
    <Card>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <Field id="qh-discount" label={t("discount")}>
          <Input
            id="qh-discount"
            value={value.discount}
            onChange={(e) => set({ discount: e.target.value })}
            inputMode="decimal"
            dir="ltr"
            className="text-start tabular"
          />
        </Field>
        <Field id="qh-reason" label={t("discountReason")}>
          <Input
            id="qh-reason"
            value={value.discountReason}
            onChange={(e) => set({ discountReason: e.target.value })}
          />
        </Field>
        <Field id="qh-valid" label={t("validUntilLabel")}>
          <DateInput id="qh-valid" value={value.validUntil} onValueChange={(validUntil) => set({ validUntil })} />
        </Field>
        <Field id="qh-terms" label={t("terms")} className="sm:col-span-2">
          <Textarea id="qh-terms" value={value.terms} onChange={(e) => set({ terms: e.target.value })} />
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
