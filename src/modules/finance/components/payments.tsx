"use client";
import { useOpenOnParam } from "@/components/shells/use-open-on-param";
import { Paperclip, Plus, Undo2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { FileUpload, type Attachment } from "@/components/trust/file-upload";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { ActionResult } from "@/lib/actions/define-action";
import { useActionRunner } from "@/lib/actions/use-action";
import { formatEGP } from "@/lib/money";
import {
  allocateCreditAction,
  attachReceiptAction,
  clientMoneyAction,
  recordPaymentAction,
  searchPaymentClientsAction,
  voidPaymentAction,
} from "../actions";
import { RECEIPT_REQUIRED_METHODS } from "../rules";
import { ReceiptLink, type Receipt } from "./receipt";
import { amountOf, SplitEditor, splitOf, type OpenInvoice } from "./split";

const METHODS = ["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"] as const;

type Money = { invoices: OpenInvoice[]; open: string; credit: string };

/** The chosen client's open invoices and credit, loaded when the choice changes. */
function useClientMoney(clientId: string | null) {
  const [state, setState] = useState<{ id: string; money: Money | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!clientId) return;
    let live = true;
    void clientMoneyAction({ clientId }).then((r) => {
      if (live) setState({ id: clientId, money: r.ok ? r.data : null, failed: !r.ok });
    });
    return () => {
      live = false;
    };
  }, [clientId]);
  const mine = state && state.id === clientId ? state : null;
  return { money: mine?.money ?? null, failed: !!mine?.failed };
}

/** "تسجيل دفعة": any client, amount, method, receipt, date, and which invoices it pays. */
export function RecordPaymentButton({ today }: { today: string }) {
  const t = useTranslations("payments");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  useOpenOnParam("new", () => setOpen(true));
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        {t("new")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")} className="max-w-xl">
          <DialogTitle>{t("new")}</DialogTitle>
          <DialogDescription>{t("autoHint")}</DialogDescription>
          {/* mounted per opening: a new operation id and an empty form */}
          {open ? <PaymentForm today={today} onClose={() => setOpen(false)} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function PaymentForm({ today, onClose }: { today: string; onClose: () => void }) {
  const t = useTranslations("payments");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [client, setClient] = useState<ComboOption | null>(null);
  const [f, setF] = useState({
    amount: "",
    method: "CASH" as (typeof METHODS)[number],
    reference: "",
    receivedAt: today,
  });
  const [receipt, setReceipt] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [typed, setTyped] = useState<Record<string, string> | null>(null);
  const [cmid] = useState(() => crypto.randomUUID());
  const { money, failed } = useClientMoney(client?.id ?? null);
  const needsReceipt = RECEIPT_REQUIRED_METHODS.includes(f.method);
  const search = useCallback(async (q: string) => {
    const r = await searchPaymentClientsAction({ q });
    return r.ok
      ? r.data.map((c) => ({
          id: c.id,
          label: c.name,
          hint: c.open === "0.00" ? c.code : formatEGP(c.open),
        }))
      : [];
  }, []);
  const split = money ? splitOf(f.amount, money.invoices, typed) : null;
  return (
    <form
      className="mt-4 grid gap-4 sm:grid-cols-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const amount = amountOf(f.amount);
        if (!client) return setError(t("clientRequired"));
        if (!amount || amount === "0") return setError(t("amountRequired"));
        if (needsReceipt && !receipt[0]) return setError(t("receiptRequired"));
        if (split && !split.valid) return setError(t("splitInvalid"));
        run(
          () =>
            recordPaymentAction({
              clientId: client.id,
              amount,
              method: f.method,
              reference: f.reference || null,
              receivedAt: f.receivedAt,
              receiptAssetId: receipt[0]?.id ?? null,
              allocations: split && money!.invoices.length ? split.allocations : null,
              clientMutationId: cmid,
            }),
          (r) => {
            toast.success(r.released.length ? `${t("recorded")} — ${t("released")}` : t("recorded"));
            onClose();
            router.refresh();
          },
          { inline: true },
        );
      }}
    >
      <Field id="pay-client" label={t("client")} className="sm:col-span-2">
        <Combobox
          id="pay-client"
          value={client}
          onChange={(c) => (setClient(c), setTyped(null), setError(null))}
          search={search}
          placeholder={t("searchClient")}
          emptyText={t("noClient")}
          loadingText={tc("loading")}
          clearLabel={tc("remove")}
        />
      </Field>
      {money ? (
        <p className="text-sm text-ink-700 sm:col-span-2">
          {t("openBalance")}: <MoneyText value={money.open} />
          {money.credit !== "0.00" ? (
            <>
              {" · "}
              {t("credit")}: <MoneyText value={money.credit} />
            </>
          ) : null}
        </p>
      ) : null}
      <Field id="pay-amount" label={t("amount")}>
        <Input
          id="pay-amount"
          inputMode="decimal"
          dir="ltr"
          required
          value={f.amount}
          onChange={(e) => setF({ ...f, amount: e.target.value })}
        />
      </Field>
      <Field id="pay-method" label={t("method")}>
        <NativeSelect
          id="pay-method"
          value={f.method}
          onChange={(e) => setF({ ...f, method: e.target.value as (typeof METHODS)[number] })}
        >
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {t(`methods.${m}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="pay-ref" label={t("reference")}>
        <Input
          id="pay-ref"
          dir="ltr"
          maxLength={120}
          value={f.reference}
          onChange={(e) => setF({ ...f, reference: e.target.value })}
        />
      </Field>
      <Field id="pay-date" label={t("date")}>
        <DateInput
          id="pay-date"
          max={today}
          required
          value={f.receivedAt}
          onValueChange={(v) => setF({ ...f, receivedAt: v })}
        />
      </Field>
      <FileUpload
        className="sm:col-span-2"
        label={t("receipt")}
        hint={needsReceipt ? t("receiptHint") : t("receiptOptional")}
        kind="RECEIPT"
        documents
        required={needsReceipt}
        value={receipt}
        onChange={setReceipt}
        onBusy={setUploading}
      />
      {money ? (
        <div className="sm:col-span-2">
          <SplitEditor total={f.amount} invoices={money.invoices} typed={typed} onChange={setTyped} />
        </div>
      ) : client && !failed ? (
        <Skeleton className="h-16 w-full sm:col-span-2" />
      ) : null}
      <div className="sm:col-span-2">
        <InlineError error={error ?? (failed ? t("loadFailed") : null)} />
      </div>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          {tc("cancel")}
        </Button>
        <Button type="submit" loading={pending} disabled={uploading || (!!client && !money)}>
          {t("new")}
        </Button>
      </div>
    </form>
  );
}

export interface PaymentRow {
  id: string;
  client: { id: string; name: string };
  amount: string;
  method: string;
  reference: string | null;
  receivedAt: string;
  voided: boolean;
  voidReason: string | null;
  receipt: Receipt | null;
  allocated: string;
  credit: string;
  invoices: { id: string; number: string | null; amount: string }[];
}

export function PaymentsList({
  rows,
  canManage,
}: {
  rows: PaymentRow[];
  canManage: boolean;
  /** A receipt can be added to a recorded payment. */
}) {
  const t = useTranslations("payments");
  const [voiding, setVoiding] = useState<PaymentRow | null>(null);
  const [allocating, setAllocating] = useState<PaymentRow | null>(null);
  const [attaching, setAttaching] = useState<PaymentRow | null>(null);
  if (rows.length === 0) return <p className="p-6 text-center text-sm text-ink-500">{t("empty")}</p>;
  return (
    <>
      <ul className="divide-y divide-ink-100">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink-900">{p.client.name}</p>
              <p className="text-xs text-ink-500">
                <DateText value={p.receivedAt} /> · {t(`methods.${p.method}`)}
                {p.reference ? (
                  <>
                    {" · "}
                    <bdi dir="ltr">{p.reference}</bdi>
                  </>
                ) : null}
                {p.invoices.length ? (
                  <>
                    {" · "}
                    <bdi dir="ltr">{p.invoices.map((i) => i.number).join(", ")}</bdi>
                  </>
                ) : null}
              </p>
              {p.voided && p.voidReason ? <p className="text-xs text-danger-600">{p.voidReason}</p> : null}
            </div>
            {p.receipt ? <ReceiptLink receipt={p.receipt} /> : null}
            <div className="text-end text-sm">
              <MoneyText value={p.amount} className={p.voided ? "line-through opacity-60" : ""} />
              {!p.voided && Number(p.credit) > 0 ? (
                <p className="text-xs text-warning-700">
                  {t("credit")}: <MoneyText value={p.credit} />
                </p>
              ) : null}
            </div>
            {p.voided ? <StatusChip tone="neutral">{t("voided")}</StatusChip> : null}
            {canManage && !p.voided ? (
              <div className="flex flex-wrap gap-1">
                {!p.receipt ? (
                  <Button size="sm" variant="secondary" onClick={() => setAttaching(p)}>
                    <Paperclip aria-hidden />
                    {t("addReceipt")}
                  </Button>
                ) : null}
                {Number(p.credit) > 0 ? (
                  <Button size="sm" variant="secondary" onClick={() => setAllocating(p)}>
                    <Wand2 aria-hidden />
                    {t("allocateCredit")}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setVoiding(p)}
                  aria-label={`${t("void")} — ${p.client.name}`}
                >
                  <Undo2 aria-hidden className="rtl:-scale-x-100" />
                  {t("void")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {voiding ? (
        <ReasonDialog
          title={t("void")}
          label={t("voidReason")}
          onClose={() => setVoiding(null)}
          onSubmit={(reason) => voidPaymentAction({ paymentId: voiding.id, reason })}
        />
      ) : null}
      {allocating ? <CreditDialog payment={allocating} onClose={() => setAllocating(null)} /> : null}
      {attaching ? <ReceiptDialog payment={attaching} onClose={() => setAttaching(null)} /> : null}
    </>
  );
}

/** Where a payment's unused money goes: the same editable split. */
function CreditDialog({ payment, onClose }: { payment: PaymentRow; onClose: () => void }) {
  const t = useTranslations("payments");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [typed, setTyped] = useState<Record<string, string> | null>(null);
  const { money, failed } = useClientMoney(payment.client.id);
  const split = money ? splitOf(payment.credit, money.invoices, typed) : null;
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")} className="max-w-xl">
        <DialogTitle>{t("allocateCredit")}</DialogTitle>
        <DialogDescription>
          {payment.client.name} — {t("credit")}: {formatEGP(payment.credit)}
        </DialogDescription>
        <form
          className="mt-4 space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!split?.valid || split.allocations.length === 0) return setError(t("splitInvalid"));
            run(
              () => allocateCreditAction({ paymentId: payment.id, allocations: split.allocations }),
              () => (toast.success(t("allocatedDone")), onClose(), router.refresh()),
              { inline: true },
            );
          }}
        >
          {money ? (
            <SplitEditor total={payment.credit} invoices={money.invoices} typed={typed} onChange={setTyped} />
          ) : failed ? null : (
            <Skeleton className="h-16 w-full" />
          )}
          <InlineError error={error ?? (failed ? t("loadFailed") : null)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending} disabled={!money?.invoices.length}>
              {t("allocateCredit")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReceiptDialog({ payment, onClose }: { payment: PaymentRow; onClose: () => void }) {
  const t = useTranslations("payments");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [receipt, setReceipt] = useState<Attachment[]>([]);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("addReceipt")}</DialogTitle>
        <DialogDescription>
          {payment.client.name} — {formatEGP(payment.amount)}
        </DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => attachReceiptAction({ paymentId: payment.id, receiptAssetId: receipt[0]!.id }),
              () => (toast.success(t("receiptSaved")), onClose(), router.refresh()),
              { inline: true },
            );
          }}
        >
          <FileUpload label={t("receipt")} kind="RECEIPT" documents value={receipt} onChange={setReceipt} />
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending} disabled={!receipt[0]}>
              {tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A small "why?" dialog shared by voids, dismissals and unlocks. */
export function ReasonDialog({
  title,
  label,
  onClose,
  onSubmit,
  done,
  tone = "danger",
}: {
  title: string;
  label: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<ActionResult<unknown>>;
  /** Toast shown after success. */
  done?: string;
  /** Red only for destructive actions (void); neutral for unlock / dismiss. */
  tone?: "danger" | "primary";
}) {
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{label}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => onSubmit(reason) as never,
              () => (done ? toast.success(done) : null, onClose(), router.refresh()),
              { inline: true },
            );
          }}
        >
          <Field id="reason-text" label={label}>
            <Textarea
              id="reason-text"
              rows={2}
              required
              minLength={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" variant={tone === "danger" ? "danger" : "primary"} loading={pending}>
              {title}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
