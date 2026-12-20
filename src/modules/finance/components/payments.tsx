"use client";
import { Plus, Undo2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import type { ActionResult } from "@/lib/actions/define-action";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { allocateCreditAction, recordPaymentAction, voidPaymentAction } from "../actions";

const METHODS = ["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"] as const;

/** "تسجيل دفعة": client, amount, method, reference, date — allocated oldest-due-first by the server. */
export function RecordPaymentButton({
  clients,
  today,
}: {
  clients: { id: string; name: string; open: string }[];
  today: string;
}) {
  const t = useTranslations("payments");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, error, setError } = useActionRunner();
  const [f, setF] = useState({
    clientId: clients[0]?.id ?? "",
    amount: "",
    method: "CASH" as (typeof METHODS)[number],
    reference: "",
    receivedAt: today,
  });
  const [cmid, setCmid] = useState(() => crypto.randomUUID());
  const client = clients.find((c) => c.id === f.clientId);
  return (
    <>
      <Button
        size="sm"
        onClick={() => (setError(null), setCmid(crypto.randomUUID()), setOpen(true))}
        disabled={clients.length === 0}
      >
        <Plus aria-hidden />
        {t("new")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("new")}</DialogTitle>
          <DialogDescription>{t("autoHint")}</DialogDescription>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  recordPaymentAction({
                    clientId: f.clientId,
                    amount: normalizeNumberInput(f.amount),
                    method: f.method,
                    reference: f.reference || null,
                    receivedAt: f.receivedAt,
                    clientMutationId: cmid,
                  }),
                (r) => {
                  toast.success(r.released.length ? `${t("recorded")} — ${t("released")}` : t("recorded"));
                  setOpen(false);
                  setF((x) => ({ ...x, amount: "", reference: "" }));
                  router.refresh();
                },
                { inline: true },
              );
            }}
          >
            <Field id="pay-client" label={t("client")} className="sm:col-span-2">
              <NativeSelect
                id="pay-client"
                value={f.clientId}
                onChange={(e) => setF({ ...f, clientId: e.target.value })}
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {client ? (
              <p className="text-sm text-ink-700 sm:col-span-2">
                {t("openBalance")}: <MoneyText value={client.open} />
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
              <Input
                id="pay-date"
                type="date"
                dir="ltr"
                max={today}
                required
                value={f.receivedAt}
                onChange={(e) => setF({ ...f, receivedAt: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-2">
              <InlineError error={error} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                {t("new")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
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
  allocated: string;
  credit: string;
  invoices: { id: string; number: string | null; amount: string }[];
}

export function PaymentsList({ rows, canManage }: { rows: PaymentRow[]; canManage: boolean }) {
  const t = useTranslations("payments");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [voiding, setVoiding] = useState<PaymentRow | null>(null);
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
                {Number(p.credit) > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => allocateCreditAction({ paymentId: p.id }),
                        () => (toast.success(t("allocatedDone")), router.refresh()),
                      )
                    }
                  >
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
    </>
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
