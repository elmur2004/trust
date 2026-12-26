"use client";
import { Check, HandCoins, RotateCcw, Scale, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { isNegativeMoney } from "@/lib/money";
import { advanceAction, correctAction, returnAction, reviewSpendsAction, settleAction } from "../actions";
import type { CustodyTxDTO } from "../repo";

const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", CANCELLED: "neutral" } as const;

export function TxLine({ tx, children }: { tx: CustodyTxDTO; children?: React.ReactNode }) {
  const t = useTranslations("custody");
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
      {tx.photoId ? (
        <a href={`/api/media/${tx.photoId}`} target="_blank" rel="noreferrer" aria-label={t("photo")}>
          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
          <img
            src={`/api/media/${tx.photoId}?thumb=1`}
            alt={t("photo")}
            className="size-14 rounded-xl object-cover"
            loading="lazy"
          />
        </a>
      ) : null}
      <div className="min-w-0 flex-1 basis-22">
        <p className="font-medium text-ink-900">
          {t(`types.${tx.type}`)}
          {tx.category ? ` · ${tx.category}` : ""}
          {tx.correction ? ` · ${t("correction")}` : ""}
        </p>
        <p className="text-xs text-ink-500">
          <DateText value={tx.occurredAt} />
          {tx.project ? ` · ${tx.project.name}` : ""}
          {tx.note ? ` · ${tx.note}` : ""}
        </p>
        {tx.rejectReason ? <p className="text-xs text-danger-600">{tx.rejectReason}</p> : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
        <MoneyText
          value={tx.amount}
          className={cn("font-medium", tx.type === "ADVANCE" ? "text-success-600" : "text-ink-900")}
        />
        <span className="flex gap-1">
          <StatusChip tone={TONE[tx.status as keyof typeof TONE] ?? "neutral"}>{t(`statuses.${tx.status}`)}</StatusChip>
          {tx.corrected ? <StatusChip tone="neutral">{t("corrected")}</StatusChip> : null}
        </span>
        {children}
      </div>
    </div>
  );
}

/** The accountant's account sheet: review pending spends in bulk, hand out / take back cash, correct, settle. */
export function CustodySheet({
  employeeId,
  balance,
  pending,
  history,
  canSettle,
}: {
  employeeId: string;
  balance: string;
  pending: CustodyTxDTO[];
  history: CustodyTxDTO[];
  canSettle: boolean;
}) {
  const t = useTranslations("custody");
  const router = useRouter();
  const { run, pending: busy } = useActionRunner();
  const [picked, setPicked] = useState<string[]>([]);
  const [dialog, setDialog] = useState<null | "advance" | "return" | "settle" | "reject" | { correct: string }>(null);
  const done = () => (setPicked([]), setDialog(null), router.refresh());
  const chosen = pending.filter((p) => picked.includes(p.id)); // what is on the screen, not what was once ticked
  const review = async (decision: "APPROVE" | "REJECT", reason?: string) => {
    const r = await reviewSpendsAction({
      txIds: chosen.map((p) => p.id),
      seen: Object.fromEntries(chosen.map((p) => [p.id, p.seen])),
      decision,
      reason,
    });
    if (r.ok && r.data.reviewed) toast.success(t("reviewed", { n: r.data.reviewed }));
    if (r.ok && r.data.changed.length) toast.warning(t("changedMeanwhile", { n: r.data.changed.length }));
    return r;
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-ink-500">{t("balance")}</p>
          <p
            className={`font-display text-[min(1.875rem,9vw)] ${isNegativeMoney(balance) ? "text-danger-600" : "text-ink-900"}`}
          >
            <MoneyText value={balance} />
          </p>
          {isNegativeMoney(balance) ? <p className="text-xs text-danger-600">{t("owed")}</p> : null}
        </div>
        {canSettle ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setDialog("advance")}>
              <HandCoins aria-hidden />
              {t("advance")}
            </Button>
            <Button variant="secondary" onClick={() => setDialog("return")}>
              <Undo2 aria-hidden className="rtl:-scale-x-100" />
              {t("returnCash")}
            </Button>
            <Button onClick={() => setDialog("settle")}>
              <Scale aria-hidden />
              {t("settle")}
            </Button>
          </div>
        ) : null}
      </div>

      <section className="space-y-3 rounded-card bg-surface p-4 shadow-card md:p-6" aria-labelledby="pending-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="pending-h" className="font-display text-lg text-ink-900">
            {t("pending")} ({pending.length})
          </h2>
          {canSettle && pending.length ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPicked(chosen.length === pending.length ? [] : pending.map((p) => p.id))}
              >
                {chosen.length === pending.length ? t("deselectAll") : t("selectAll")}
              </Button>
              <Button
                size="sm"
                variant="tonal"
                wrap
                disabled={!chosen.length || busy}
                onClick={() => run(() => review("APPROVE"), done)}
              >
                <Check aria-hidden />
                {t("approveSelected", { n: chosen.length })}
              </Button>
              <Button
                size="sm"
                variant="quiet-danger"
                wrap
                className="ms-2"
                disabled={!chosen.length}
                onClick={() => setDialog("reject")}
              >
                <X aria-hidden />
                {t("rejectSelected", { n: chosen.length })}
              </Button>
            </div>
          ) : null}
        </div>
        {pending.length === 0 ? <p className="text-sm text-ink-500">{t("noPending")}</p> : null}
        <ul className="divide-y divide-ink-100">
          {pending.map((tx) => (
            <li key={tx.id} className="flex items-center gap-2 py-3">
              {canSettle ? (
                <label className="grid size-11 cursor-pointer place-items-center">
                  <Checkbox
                    aria-label={`${tx.category ?? ""} ${tx.amount}`}
                    checked={picked.includes(tx.id)}
                    onChange={(e) =>
                      setPicked((xs) => (e.target.checked ? [...xs, tx.id] : xs.filter((x) => x !== tx.id)))
                    }
                  />
                </label>
              ) : null}
              <div className="min-w-0 flex-1">
                <TxLine tx={tx} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="hist-h">
        <h2 id="hist-h" className="font-display text-lg text-ink-900">
          {t("history")}
        </h2>
        {history.length === 0 ? <p className="text-sm text-ink-500">{t("noHistory")}</p> : null}
        <ul className="divide-y divide-ink-100 rounded-card bg-surface px-4 shadow-card md:px-6">
          {history.map((tx) => (
            <li key={tx.id} className="py-3">
              <TxLine tx={tx}>
                {canSettle && tx.status === "APPROVED" && !tx.correction && !tx.corrected && tx.type !== "SETTLE" ? (
                  <Button size="sm" variant="ghost" onClick={() => setDialog({ correct: tx.id })}>
                    <RotateCcw aria-hidden className="rtl:-scale-x-100" />
                    {t("correct")}
                  </Button>
                ) : null}
              </TxLine>
            </li>
          ))}
        </ul>
      </section>

      {dialog === "advance" || dialog === "return" ? (
        <CashDialog kind={dialog} employeeId={employeeId} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog === "settle" ? (
        <TextDialog
          title={t("settle")}
          description={t("settleHint")}
          label={t("note")}
          optional
          onClose={() => setDialog(null)}
          submit={(note) => settleAction({ employeeId, note: note || null })}
          onDone={() => (toast.success(t("settled")), done())}
        />
      ) : null}
      {dialog === "reject" ? (
        <TextDialog
          title={t("reject")}
          label={t("rejectReason")}
          onClose={() => setDialog(null)}
          submit={(reason) => review("REJECT", reason)}
          onDone={done}
        />
      ) : null}
      {dialog && typeof dialog === "object" ? (
        <TextDialog
          title={t("correct")}
          label={t("correctNote")}
          onClose={() => setDialog(null)}
          submit={(note) => correctAction({ txId: dialog.correct, note })}
          onDone={done}
        />
      ) : null}
    </div>
  );
}

function CashDialog({
  kind,
  employeeId,
  onClose,
  onDone,
}: {
  kind: "advance" | "return";
  employeeId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("custody");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [cmid] = useState(() => crypto.randomUUID()); // one per dialog: a double-click records the cash once
  const title = kind === "advance" ? t("advance") : t("returnCash");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t("amount")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const input = {
              employeeId,
              amount: normalizeNumberInput(amount),
              note: note || null,
              clientMutationId: cmid,
            };
            run(
              () => (kind === "advance" ? advanceAction(input) : returnAction(input)),
              () => (toast.success(t("done")), onDone()),
              { inline: true },
            );
          }}
        >
          <Field id="cash-amount" label={t("amount")}>
            <Input
              id="cash-amount"
              inputMode="decimal"
              dir="ltr"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field id="cash-note" label={t("note")}>
            <Input id="cash-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {title}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TextDialog({
  title,
  description,
  label,
  optional,
  onClose,
  submit,
  onDone,
}: {
  title: string;
  description?: string;
  label: string;
  optional?: boolean;
  onClose: () => void;
  submit: (text: string) => Promise<import("@/lib/actions/define-action").ActionResult<unknown>>;
  onDone: () => void;
}) {
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [text, setText] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description ?? label}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => submit(text.trim()), onDone, { inline: true });
          }}
        >
          <Field id="txt-dlg" label={label}>
            <Textarea
              id="txt-dlg"
              rows={2}
              maxLength={500}
              required={!optional}
              minLength={optional ? 0 : 3}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {title}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
