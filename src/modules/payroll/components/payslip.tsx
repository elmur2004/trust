"use client";
/** A payslip for staff: lines with their evidence, manual lines and the custody deduction while the run is COMPUTED. */
import { Coins, MessageSquarePlus, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { formatEGP, formatQty } from "@/lib/money";
import { dmy } from "@/lib/time";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { addCommentAction, addManualLineAction, removeManualLineAction, setCustodyDeductionAction } from "../actions";
import type { PayslipDetailDTO } from "../repo";
import { TextDialog } from "./run";

/** Where a line comes from: the report itself, else the evidence page for the day, request, leave or adjustment. */
const evidenceHref = (type: string | null, id: string | null) =>
  !type || !id ? null : type === "DailyReport" ? `/reports/${id}` : `/payroll/evidence/${type}/${id}`;

export function PayslipLines({
  p,
  editable,
  canComment,
}: {
  p: PayslipDetailDTO;
  editable: boolean;
  canComment?: boolean;
}) {
  const t = useTranslations("payroll");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [dialog, setDialog] = useState<null | "line" | "custody">(null);
  const [commenting, setCommenting] = useState<PayslipDetailDTO["lines"][number] | null>(null);
  const custodyLine = p.lines.find((l) => l.ruleKind === "CUSTODY");
  const groups = [
    { kind: "EARNING", title: t("earnings"), total: p.earnings },
    { kind: "DEDUCTION", title: t("deductions"), total: p.deductions },
  ] as const;
  return (
    <div className="space-y-4">
      {editable ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setDialog("line")}>
            <Plus aria-hidden />
            {t("addLine")}
          </Button>
          <Button variant="secondary" onClick={() => setDialog("custody")}>
            <Coins aria-hidden />
            {t("custody")}
          </Button>
        </div>
      ) : null}
      {groups.map((g) => (
        <section
          key={g.kind}
          className="overflow-clip rounded-card bg-surface shadow-card"
          aria-labelledby={`g-${g.kind}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-ink-100 px-4 py-3">
            <h2 id={`g-${g.kind}`} className="font-display text-lg text-ink-900">
              {g.title}
            </h2>
            <MoneyText
              value={g.total}
              className={g.kind === "DEDUCTION" && g.total !== "0.00" ? "text-danger-600" : "text-ink-900"}
            />
          </div>
          <ul className="divide-y divide-ink-100">
            {p.lines
              .filter((l) => l.kind === g.kind)
              .map((l) => {
                const href = evidenceHref(l.evidenceType, l.evidenceId);
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1 basis-32">
                      <p className="text-ink-900">{l.label}</p>
                      <p className="text-xs text-ink-500">
                        {t(`rules.${l.ruleKind}`)} · <span className="sr-only">{t("basis")} </span>
                        <bdi dir="ltr" className="tabular">
                          {formatQty(l.qty)} × {formatEGP(l.rate, { withCurrency: false })}
                        </bdi>
                        {l.note ? ` · ${l.note}` : ""}
                        {href ? (
                          <>
                            {" · "}
                            <Link href={href} className="underline underline-offset-4">
                              {t(`evidence.${l.evidenceType}`)}
                            </Link>
                          </>
                        ) : null}
                      </p>
                    </div>
                    {l.isManual ? <StatusChip tone="info">{t("rules.MANUAL")}</StatusChip> : null}
                    <MoneyText value={l.amount} />
                    {canComment ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-11"
                        aria-label={`${t("commentOnLine")} — ${l.label}`}
                        onClick={() => setCommenting(l)}
                      >
                        <MessageSquarePlus aria-hidden />
                      </Button>
                    ) : null}
                    {editable && l.isManual ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-11"
                        aria-label={`${t("removeLine")} — ${l.label}`}
                        disabled={pending}
                        onClick={() =>
                          run(
                            () => removeManualLineAction({ lineId: l.id }),
                            () => router.refresh(),
                          )
                        }
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-card px-4 py-4 text-ink-950 bg-gold-gradient">
        <span className="font-display text-lg">{t("net")}</span>
        <MoneyText value={p.net} tone="inherit" className="font-display text-[min(1.5rem,7vw)]" />
      </div>
      {p.notDeducted.length ? (
        <section className="rounded-card bg-gold-50 p-4 text-sm text-ink-900" aria-labelledby="nd-h">
          <h2 id="nd-h" className="font-medium">
            {t("notDeducted.title")}
          </h2>
          <ul>
            {p.notDeducted.map((x) => (
              <li key={x.exceptionId} className="flex flex-wrap items-center gap-x-3">
                <span>{t(`notDeducted.${x.reason}`, { date: dmy(x.workDate) })}</span>
                <Link
                  href={`/payroll/evidence/AttendanceException/${x.exceptionId}`}
                  className="inline-flex min-h-11 items-center underline underline-offset-4"
                >
                  {t("openDay")}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {commenting ? (
        <TextDialog
          title={t("commentOnLine")}
          label={t("commentOn", { label: commenting.label })}
          onClose={() => setCommenting(null)}
          submit={(text) => addCommentAction({ runId: p.run.id, payslipId: p.id, lineKey: commenting.lineKey, text })}
          onDone={() => (setCommenting(null), toast.success(t("commented")), router.refresh())}
        />
      ) : null}
      {dialog === "line" ? (
        <ManualLineDialog
          runId={p.run.id}
          employeeId={p.employeeId}
          onClose={() => setDialog(null)}
          onDone={() => (setDialog(null), toast.success(t("lineAdded")), router.refresh())}
        />
      ) : null}
      {dialog === "custody" ? (
        <CustodyDialog
          runId={p.run.id}
          employeeId={p.employeeId}
          balance={p.custodyBalance}
          current={custodyLine?.amount ?? null}
          onClose={() => setDialog(null)}
          onDone={() => (setDialog(null), router.refresh())}
        />
      ) : null}
    </div>
  );
}

function ManualLineDialog({
  runId,
  employeeId,
  onClose,
  onDone,
}: {
  runId: string;
  employeeId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("payroll");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState({ kind: "EARNING", label: "", amount: "", note: "" });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("addLine")}</DialogTitle>
        <DialogDescription>{t("note")}</DialogDescription>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                addManualLineAction({
                  runId,
                  employeeId,
                  kind: f.kind,
                  label: f.label.trim(),
                  amount: normalizeNumberInput(f.amount),
                  note: f.note.trim(),
                }),
              onDone,
              { inline: true },
            );
          }}
        >
          <Field id="ml-kind" label={t("kind")}>
            <NativeSelect id="ml-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              <option value="EARNING">{t("earning")}</option>
              <option value="DEDUCTION">{t("deduction")}</option>
            </NativeSelect>
          </Field>
          <Field id="ml-amount" label={t("amount")}>
            <Input
              id="ml-amount"
              inputMode="decimal"
              dir="ltr"
              required
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          </Field>
          <Field id="ml-label" label={t("label")} className="sm:col-span-2">
            <Input
              id="ml-label"
              required
              minLength={2}
              maxLength={120}
              value={f.label}
              onChange={(e) => setF({ ...f, label: e.target.value })}
            />
          </Field>
          <Field id="ml-note" label={t("note")} className="sm:col-span-2">
            <Textarea
              id="ml-note"
              rows={2}
              required
              minLength={3}
              maxLength={300}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </Field>
          <div className="sm:col-span-2">
            <InlineError error={error} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("addLine")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CustodyDialog({
  runId,
  employeeId,
  balance,
  current,
  onClose,
  onDone,
}: {
  runId: string;
  employeeId: string;
  balance: string;
  current: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("payroll");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [amount, setAmount] = useState(current ?? "");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("custody")}</DialogTitle>
        <DialogDescription>{t("custodyHint")}</DialogDescription>
        <p className="mt-3 text-sm text-ink-700">
          {t("custodyBalance")}: <MoneyText value={balance} />
        </p>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => setCustodyDeductionAction({ runId, employeeId, amount: normalizeNumberInput(amount) }), onDone, {
              inline: true,
            });
          }}
        >
          <Field id="cu-amount" label={t("custodyAmount")}>
            <Input
              id="cu-amount"
              inputMode="decimal"
              dir="ltr"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex flex-wrap justify-end gap-2">
            {current ? (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  run(() => setCustodyDeductionAction({ runId, employeeId, amount: null }), onDone, { inline: true })
                }
              >
                {t("custodyClear")}
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("custody")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
