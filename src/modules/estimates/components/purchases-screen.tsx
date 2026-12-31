"use client";
/** What the client buys for his own site: his papers, what is paid of them, and which lines of the estimate they are for. */
import { Paperclip, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { FileUpload, type Attachment } from "@/components/trust/file-upload";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { D, formatEGP, lineTotal, sum, zQtyPositive, zRate } from "@/lib/money";
import {
  addPurchasePaymentAction,
  deletePurchaseAction,
  deletePurchasePaymentAction,
  savePurchaseAction,
} from "../actions";
import type { PurchasesDto } from "../purchases/repo";
import { PURCHASE_KINDS, PURCHASE_METHODS, PURCHASE_STATES } from "../purchases/schema";

type Paper = PurchasesDto["papers"][number];
type Dlg = { kind: "paper"; paper: Paper | null } | { kind: "pay"; paper: Paper } | null;

const STATE_TONE = { COUNTED: "success", DUPLICATE: "neutral", NO_VALUE: "neutral", OUT_OF_SCOPE: "neutral" } as const;
const PAY_TONE = { paid: "success", unpaid: "warning", partial: "info", over: "danger" } as const;

export function PurchasesScreen({
  data,
  estimateId,
  clientId,
  frozen,
  today,
}: {
  data: PurchasesDto;
  estimateId: string;
  clientId: string | null;
  /** The version on screen keeps its figures; new papers reach the next one. */
  frozen: boolean;
  today: string;
}) {
  const t = useTranslations("estimates.purchases");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const [dlg, setDlg] = useState<Dlg>(null);
  const lineName = new Map(data.lineOptions.map((l) => [l.key, l.label]));
  const done = (message: string) => {
    toast.success(message);
    setDlg(null);
    router.refresh();
  };
  const add = data.canEdit ? (
    <Button onClick={() => setDlg({ kind: "paper", paper: null })}>
      <Plus aria-hidden />
      {t("add")}
    </Button>
  ) : null;

  return (
    <div className="space-y-4">
      {frozen && data.canEdit ? (
        <p role="status" className="rounded-panel bg-info-50 px-4 py-3 text-sm text-info-600">
          {t("frozen")}
        </p>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-4">
          {data.papers.length === 0 ? (
            <Card>
              <EmptyState title={t("empty")} body={t("emptyBody")} action={add} />
            </Card>
          ) : (
            <>
              <div className="flex justify-end">{add}</div>
              <ul className="space-y-4">
                {data.papers.map((p) => (
                  <li key={p.id}>
                    <Card className="space-y-3" data-testid="paper">
                      <header className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="font-medium text-ink-900">{p.supplierName}</h2>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-500">
                            <span>{t(`kinds.${p.kind}`)}</span>
                            {p.number ? <bdi dir="ltr">{p.number}</bdi> : null}
                            {p.date ? <DateText value={p.date} /> : null}
                          </p>
                          <p className="mt-2 flex flex-wrap gap-1">
                            {p.state !== "COUNTED" ? (
                              <StatusChip tone={STATE_TONE[p.state]}>{t(`states.${p.state}`)}</StatusChip>
                            ) : p.kind === "RETURN" ? null : (
                              <StatusChip tone={PAY_TONE[p.payState]}>{t(`payStates.${p.payState}`)}</StatusChip>
                            )}
                          </p>
                        </div>
                        <div className="text-end">
                          <MoneyText value={p.netTotal} className="font-display text-lg text-ink-900" />
                          {D(p.open).gt(0) && p.state === "COUNTED" && p.kind !== "RETURN" ? (
                            <p className="text-sm text-ink-500">
                              {t("open")}: <MoneyText value={p.open} />
                            </p>
                          ) : null}
                          {D(p.over).gt(0) ? (
                            <p className="text-sm text-danger-600">
                              {t("over")}: <MoneyText value={p.over} tone="inherit" />
                            </p>
                          ) : null}
                        </div>
                      </header>
                      {p.note ? <p className="text-sm whitespace-pre-line text-ink-700">{p.note}</p> : null}
                      {p.lines.length ? (
                        <Table stack caption={`${t("lines")} — ${p.supplierName}`}>
                          <THead className="text-xs">
                            <tr className="[&>th]:px-2 [&>th]:py-2">
                              <Th>{t("lineDescription")}</Th>
                              <Th>{t("lineFor")}</Th>
                              <Th numeric>{t("lineQty")}</Th>
                              <Th numeric>{t("linePrice")}</Th>
                              <Th numeric>{t("net")}</Th>
                            </tr>
                          </THead>
                          <TBody>
                            {p.lines.map((l) => (
                              <Tr key={l.id} className="[&>td]:px-2 [&>td]:py-2">
                                <Td lead>
                                  {l.descriptionAr}
                                  {l.code ? (
                                    <bdi dir="ltr" className="ms-2 text-xs text-ink-500">
                                      {l.code}
                                    </bdi>
                                  ) : null}
                                </Td>
                                <Td full label={t("lineFor")} className="text-ink-500">
                                  {(l.lineKey && lineName.get(l.lineKey)) ?? t("lineForNone")}
                                </Td>
                                <Td numeric label={t("lineQty")}>
                                  <QtyText value={l.qty} />
                                </Td>
                                <Td numeric label={t("linePrice")}>
                                  <MoneyText value={l.unitPrice} currency={false} />
                                </Td>
                                <Td numeric label={t("net")}>
                                  <MoneyText value={l.netAmount} currency={false} />
                                </Td>
                              </Tr>
                            ))}
                          </TBody>
                        </Table>
                      ) : null}
                      {p.payments.length ? (
                        <div>
                          <h3 className="text-sm font-medium text-ink-900">{t("payments")}</h3>
                          <ul className="mt-1 divide-y divide-ink-100 text-sm">
                            {p.payments.map((x) => (
                              <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                                <MoneyText value={x.amount} className="font-medium text-ink-900" />
                                <DateText value={x.date} />
                                {x.method ? <span className="text-ink-500">{t(`methods.${x.method}`)}</span> : null}
                                {x.reference ? <bdi className="text-ink-500">{x.reference}</bdi> : null}
                                {data.canEdit ? (
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="ms-auto"
                                    disabled={pending}
                                    aria-label={`${t("deletePayment")} — ${formatEGP(x.amount)}`}
                                    onClick={async () => {
                                      const ok = await ask({
                                        title: t("confirmDeletePayment", { amount: formatEGP(x.amount) }),
                                        action: t("deletePayment"),
                                        danger: true,
                                      });
                                      if (ok)
                                        run(
                                          () => deletePurchasePaymentAction({ paymentId: x.id }),
                                          () => router.refresh(),
                                        );
                                    }}
                                  >
                                    <Trash2 aria-hidden />
                                  </Button>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      <footer className="flex flex-wrap items-center gap-2">
                        {p.asset ? (
                          <a
                            href={`/api/media/${p.asset.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-11 items-center gap-2 rounded-control px-1 text-sm text-gold-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-gold-500"
                          >
                            <Paperclip aria-hidden className="size-4" />
                            {t("scan")}
                          </a>
                        ) : null}
                        {data.canEdit ? (
                          <>
                            {p.state === "COUNTED" ? (
                              <Button size="sm" variant="tonal" onClick={() => setDlg({ kind: "pay", paper: p })}>
                                <Wallet aria-hidden />
                                {t("addPayment")}
                              </Button>
                            ) : null}
                            <Button size="sm" variant="secondary" onClick={() => setDlg({ kind: "paper", paper: p })}>
                              <Pencil aria-hidden />
                              {tc("edit")}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="ms-auto"
                              disabled={pending}
                              onClick={async () => {
                                const ok = await ask({
                                  title: t("confirmDelete", { name: p.supplierName }),
                                  body: t("confirmDeleteBody"),
                                  action: t("delete"),
                                  danger: true,
                                });
                                if (ok)
                                  run(
                                    () => deletePurchaseAction({ purchaseId: p.id }),
                                    () => done(t("deleted")),
                                  );
                              }}
                            >
                              <Trash2 aria-hidden />
                              {t("delete")}
                            </Button>
                          </>
                        ) : null}
                      </footer>
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card>
            <SumList data-testid="purchase-totals">
              <SumRow label={t("totalNet")} strong>
                <MoneyText value={data.totals.net} />
              </SumRow>
              <SumRow label={t("totalPaid")}>
                <MoneyText value={data.totals.paid} />
              </SumRow>
              <SumRow label={t("totalOpen")}>
                <MoneyText value={data.totals.open} />
              </SumRow>
              {D(data.totals.unassigned).isZero() ? null : (
                <SumRow
                  total
                  label={
                    <>
                      {t("unassigned")}
                      <span className="block text-xs font-normal text-ink-500">{t("unassignedHint")}</span>
                    </>
                  }
                >
                  <MoneyText value={data.totals.unassigned} />
                </SumRow>
              )}
            </SumList>
          </Card>
          {data.byLine.length ? (
            <Card>
              <h2 className="mb-2 text-sm font-medium text-ink-900">{t("byLine")}</h2>
              <SumList>
                {data.byLine.map((l) => (
                  <SumRow key={l.id} label={l.label}>
                    <MoneyText value={l.value} />
                  </SumRow>
                ))}
              </SumList>
            </Card>
          ) : null}
        </aside>
      </div>
      {confirmDialog}
      <Dialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg?.kind === "paper" ? (
          <PaperDialog
            paper={dlg.paper}
            estimateId={estimateId}
            clientId={clientId}
            today={today}
            lineOptions={data.lineOptions}
            onDone={() => done(t("saved"))}
          />
        ) : null}
        {dlg?.kind === "pay" ? (
          <PaymentDialog paper={dlg.paper} today={today} onDone={() => done(t("paymentSaved"))} />
        ) : null}
      </Dialog>
    </div>
  );
}

// ───────────── a paper ─────────────

interface LineForm {
  key: string;
  descriptionAr: string;
  code: string;
  unitCode: string | null;
  qty: string;
  unitPrice: string;
  lineKey: string;
}
const newLine = (): LineForm => ({
  key: crypto.randomUUID(),
  descriptionAr: "",
  code: "",
  unitCode: null,
  qty: "1",
  unitPrice: "",
  lineKey: "",
});
const parsed = (l: LineForm) => {
  const q = zQtyPositive.safeParse(normalizeNumberInput(l.qty));
  const r = zRate.safeParse(normalizeNumberInput(l.unitPrice));
  return q.success && r.success ? lineTotal(q.data, r.data) : null;
};

function PaperDialog({
  paper: p,
  estimateId,
  clientId,
  today,
  lineOptions,
  onDone,
}: {
  paper: Paper | null;
  estimateId: string;
  clientId: string | null;
  today: string;
  lineOptions: PurchasesDto["lineOptions"];
  onDone: () => void;
}) {
  const t = useTranslations("estimates.purchases");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState({
    kind: p?.kind ?? ("INVOICE" as Paper["kind"]),
    state: p?.state ?? ("COUNTED" as Paper["state"]),
    supplierName: p?.supplierName ?? "",
    number: p?.number ?? "",
    date: p?.date ?? "",
    // a net equal to its lines is not a discount: left empty it keeps following them
    net: p && p.netTotal !== p.linesTotal && p.state !== "NO_VALUE" ? p.netTotal : "",
    note: p?.note ?? "",
  });
  const [lines, setLines] = useState<LineForm[]>(
    p
      ? p.lines.map((l) => ({
          key: l.id,
          descriptionAr: l.descriptionAr,
          code: l.code ?? "",
          unitCode: l.unitCode,
          qty: l.qty,
          unitPrice: l.unitPrice,
          lineKey: l.lineKey ?? "",
        }))
      : [newLine()],
  );
  const [mutationId] = useState(() => crypto.randomUUID());
  const [scan, setScan] = useState<Attachment[]>(p?.asset ? [p.asset] : []);
  const [uploading, setUploading] = useState(false);
  const setLine = (key: string, patch: Partial<LineForm>) =>
    setLines((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const used = lines.filter((l) => l.descriptionAr.trim() || l.unitPrice.trim());
  const total = sum(used.map((l) => parsed(l) ?? "0"));
  const sections = [...new Set(lineOptions.map((l) => l.section))];
  return (
    <DialogContent closeLabel={tc("close")} className="sm:max-w-3xl">
      <DialogTitle>{p ? t("edit") : t("add")}</DialogTitle>
      <DialogDescription>{t("subtitle")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () =>
              savePurchaseAction({
                id: p?.id ?? null,
                clientMutationId: p ? null : mutationId,
                seen: p?.seen ?? null,
                estimateId,
                kind: f.kind,
                state: f.state,
                supplierName: f.supplierName,
                number: f.number,
                date: f.date,
                netTotal: normalizeNumberInput(f.net),
                note: f.note,
                assetId: scan[0]?.id ?? null,
                lines: used.map((l) => ({
                  descriptionAr: l.descriptionAr,
                  code: l.code,
                  unitCode: l.unitCode,
                  qty: normalizeNumberInput(l.qty),
                  unitPrice: normalizeNumberInput(l.unitPrice) || "0",
                  lineKey: l.lineKey || null,
                })),
              }),
            onDone,
            { inline: true },
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="cp-supplier" label={t("supplier")}>
            <Input
              id="cp-supplier"
              required
              minLength={2}
              maxLength={120}
              value={f.supplierName}
              onChange={(e) => setF({ ...f, supplierName: e.target.value })}
            />
          </Field>
          <Field id="cp-kind" label={t("kind")}>
            <NativeSelect
              id="cp-kind"
              value={f.kind}
              onChange={(e) => setF({ ...f, kind: e.target.value as Paper["kind"] })}
            >
              {PURCHASE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="cp-number" label={t("number")}>
            <Input
              id="cp-number"
              maxLength={60}
              value={f.number}
              onChange={(e) => setF({ ...f, number: e.target.value })}
            />
          </Field>
          <Field id="cp-date" label={t("date")}>
            <DateInput id="cp-date" max={today} value={f.date} onValueChange={(date) => setF({ ...f, date })} />
          </Field>
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-ink-900">{t("lines")}</legend>
          {lines.map((l, i) => {
            const name = l.descriptionAr.trim() || `${t("lineDescription")} ${i + 1}`;
            return (
              <div
                key={l.key}
                className="grid grid-cols-2 gap-2 rounded-panel border border-ink-200 p-3 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto]"
                data-testid="paper-line"
              >
                <Input
                  aria-label={`${t("lineDescription")} ${i + 1}`}
                  placeholder={t("lineDescription")}
                  maxLength={300}
                  required={!!l.unitPrice.trim()}
                  className="max-sm:col-span-2"
                  value={l.descriptionAr}
                  onChange={(e) => setLine(l.key, { descriptionAr: e.target.value })}
                />
                <Input
                  aria-label={`${t("lineQty")} — ${name}`}
                  placeholder={t("lineQty")}
                  inputMode="decimal"
                  dir="ltr"
                  className="px-3 text-end tabular"
                  value={l.qty}
                  onChange={(e) => setLine(l.key, { qty: e.target.value })}
                />
                <Input
                  aria-label={`${t("linePrice")} — ${name}`}
                  placeholder={t("linePrice")}
                  inputMode="decimal"
                  dir="ltr"
                  className="px-3 text-end tabular"
                  value={l.unitPrice}
                  onChange={(e) => setLine(l.key, { unitPrice: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="max-sm:order-last max-sm:justify-self-end"
                  aria-label={`${t("removeLine")} — ${name}`}
                  onClick={() => setLines((xs) => xs.filter((x) => x.key !== l.key))}
                >
                  <Trash2 aria-hidden />
                </Button>
                <NativeSelect
                  aria-label={`${t("lineFor")} — ${name}`}
                  className="text-sm max-sm:col-span-2 sm:col-span-3"
                  value={l.lineKey}
                  onChange={(e) => setLine(l.key, { lineKey: e.target.value })}
                >
                  <option value="">
                    {t("lineFor")}: {t("lineForNone")}
                  </option>
                  {sections.map((s) => (
                    <optgroup key={s} label={s}>
                      {lineOptions
                        .filter((o) => o.section === s)
                        .map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label.slice(0, 90)}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                  {l.lineKey && !lineOptions.some((o) => o.key === l.lineKey) ? (
                    <option value={l.lineKey}>{t("lineForOther")}</option>
                  ) : null}
                </NativeSelect>
              </div>
            );
          })}
          <Button type="button" variant="ghost" size="sm" onClick={() => setLines((xs) => [...xs, newLine()])}>
            <Plus aria-hidden />
            {t("addLine")}
          </Button>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="cp-net" label={t("net")} hint={t("netHint")}>
            <Input
              id="cp-net"
              inputMode="decimal"
              dir="ltr"
              className="tabular"
              placeholder={formatEGP(total, { withCurrency: false })}
              disabled={f.state === "NO_VALUE"}
              value={f.state === "NO_VALUE" ? "" : f.net}
              onChange={(e) => setF({ ...f, net: e.target.value })}
            />
          </Field>
          <Field id="cp-state" label={t("state")}>
            <NativeSelect
              id="cp-state"
              value={f.state}
              onChange={(e) => setF({ ...f, state: e.target.value as Paper["state"] })}
            >
              {PURCHASE_STATES.map((k) => (
                <option key={k} value={k}>
                  {t(`states.${k}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="cp-note" label={t("note")} className="sm:col-span-2">
            <Textarea
              id="cp-note"
              rows={2}
              maxLength={500}
              className="min-h-16"
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </Field>
        </div>
        <FileUpload
          label={t("scan")}
          hint={clientId ? t("scanHint") : t("scanNeedsClient")}
          kind="DOCUMENT"
          target={clientId ? { clientId } : undefined}
          documents
          disabled={!clientId}
          value={scan}
          onChange={setScan}
          onBusy={setUploading}
        />
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending} disabled={uploading}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function PaymentDialog({ paper: p, today, onDone }: { paper: Paper; today: string; onDone: () => void }) {
  const t = useTranslations("estimates.purchases");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [date, setDate] = useState(today);
  const [mutationId] = useState(() => crypto.randomUUID());
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("addPayment")}</DialogTitle>
      <DialogDescription>
        {p.supplierName} · {t("open")}: <MoneyText value={p.open} />
      </DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          run(
            () =>
              addPurchasePaymentAction({
                purchaseId: p.id,
                clientMutationId: mutationId,
                date,
                amount: normalizeNumberInput(s("amount")),
                method: (s("method") || null) as (typeof PURCHASE_METHODS)[number] | null,
                reference: s("reference"),
                note: null,
              }),
            onDone,
            { inline: true },
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pp-amount" label={t("amount")}>
            <Input
              id="pp-amount"
              name="amount"
              required
              autoFocus
              inputMode="decimal"
              dir="ltr"
              className="tabular"
              defaultValue={D(p.open).gt(0) ? p.open : ""}
            />
          </Field>
          <Field id="pp-date" label={t("date")}>
            <DateInput id="pp-date" required max={today} value={date} onValueChange={setDate} />
          </Field>
          <Field id="pp-method" label={t("method")}>
            <NativeSelect id="pp-method" name="method" defaultValue="">
              <option value="">{t("noMethod")}</option>
              {PURCHASE_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`methods.${m}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="pp-ref" label={t("reference")}>
            <Input id="pp-ref" name="reference" maxLength={120} />
          </Field>
        </div>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
