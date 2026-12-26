"use client";
/** Payroll run screens: new run, the lifecycle actions, the exception-first payslip list, comments and disputes. */
import { Calculator, Check, ChevronDown, Lock, Plus, Send, Trash2, Undo2, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import {
  accountantReviewAction,
  addCommentAction,
  computeRunAction,
  createRunAction,
  deleteRunAction,
  lockRunAction,
  managerReviewAction,
  markPaidAction,
  ownerApproveAction,
  resolveCommentAction,
  resolveDisputeAction,
  sendBackAction,
} from "../actions";
import type { RunDetailDTO } from "../repo";

export const RUN_TONE: Record<string, "neutral" | "info" | "warning" | "success" | "gold" | "danger"> = {
  DRAFT: "neutral",
  COMPUTED: "info",
  ACCOUNTANT_REVIEWED: "info",
  MANAGER_REVIEWED: "warning",
  OWNER_APPROVED: "gold",
  DISPUTE_WINDOW: "gold",
  LOCKED: "success",
  PAID: "success",
};

export function NewRunButton({ defaultYear, defaultMonth }: { defaultYear: number; defaultMonth: number }) {
  const t = useTranslations("payroll");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(String(defaultYear));
  const [month, setMonth] = useState(String(defaultMonth));
  return (
    <>
      <Button onClick={() => (setError(null), setOpen(true))}>
        <Plus aria-hidden />
        {t("newRun")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("newRun")}</DialogTitle>
          <DialogDescription>{t("subtitle")}</DialogDescription>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => createRunAction({ year: Number(year), month: Number(month) }),
                (r) => (toast.success(t("created")), setOpen(false), router.push(`/payroll/${r.runId}`)),
                { inline: true },
              );
            }}
          >
            <Field id="run-year" label={t("year")}>
              <Input
                id="run-year"
                inputMode="numeric"
                dir="ltr"
                value={year}
                onChange={(e) => setYear(normalizeNumberInput(e.target.value))}
              />
            </Field>
            <Field id="run-month" label={t("month")}>
              <NativeSelect id="run-month" value={month} onChange={(e) => setMonth(e.target.value)}>
                {Array.from({ length: 12 }, (_, k) => (
                  <option key={k + 1} value={k + 1}>
                    {k + 1}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="sm:col-span-2">
              <InlineError error={error} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                <Calculator aria-hidden />
                {t("create")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

const STEPS = [
  [
    "compute",
    ["COMPUTED", "ACCOUNTANT_REVIEWED", "MANAGER_REVIEWED", "OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"],
  ],
  ["accountant", ["ACCOUNTANT_REVIEWED", "MANAGER_REVIEWED", "OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"]],
  ["manager", ["MANAGER_REVIEWED", "OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"]],
  ["owner", ["OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"]],
  ["window", ["LOCKED", "PAID"]],
  ["locked", ["LOCKED", "PAID"]],
  ["paid", ["PAID"]],
] as const;

/** Where the run is: done steps filled, the current one outlined. */
export function RunSteps({ status }: { status: string }) {
  const t = useTranslations("payroll.steps");
  const current = STEPS.findIndex(([, done]) => !(done as readonly string[]).includes(status));
  return (
    <ol className="flex flex-wrap gap-2" aria-label={t("title")}>
      {STEPS.map(([key, done], k) => {
        const ok = (done as readonly string[]).includes(status);
        const now = k === current;
        return (
          <li
            key={key}
            aria-current={now ? "step" : undefined}
            className={`inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm ${
              ok
                ? "bg-gold-100 text-ink-950"
                : now
                  ? "border-2 border-ink-950 font-medium text-ink-950"
                  : "border border-ink-200 text-ink-500"
            }`}
          >
            {ok ? <Check aria-hidden className="size-3.5" /> : null}
            {t(key)}
            <span className="sr-only"> — {ok ? t("done") : now ? t("now") : t("later")}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The buttons the current user may press at this step (the server checks again). */
export function RunActions({
  run,
  can,
  deletable,
}: {
  run: RunDetailDTO["run"];
  can: { prepare: boolean; manager: boolean; owner: boolean };
  deletable?: boolean;
}) {
  const t = useTranslations("payroll");
  const router = useRouter();
  const { run: exec, pending } = useActionRunner();
  const [sendingBack, setSendingBack] = useState(false);
  const [paying, setPaying] = useState(false);
  const [ask, confirmDialog] = useConfirm();
  const remove = async () => {
    const ok = await ask({
      title: t("deleteRunTitle", { month: run.month, year: run.year }),
      body: t("deleteRunBody"),
      action: t("deleteRun"),
      danger: true,
    });
    if (ok)
      exec(
        () => deleteRunAction({ runId: run.id }),
        () => (toast.success(t("runDeleted")), router.replace("/payroll")),
      );
  };
  const done = (msg: string) => (toast.success(msg), router.refresh());
  const s = run.status;
  const windowOver = !!run.windowEndsAt && new Date(run.windowEndsAt) <= new Date();
  return (
    <div className="flex flex-wrap gap-2">
      {can.prepare && (s === "DRAFT" || s === "COMPUTED" || s === "ACCOUNTANT_REVIEWED" || s === "MANAGER_REVIEWED") ? (
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            exec(
              () => computeRunAction({ runId: run.id }),
              (r) => done(t("computed", { n: r.payslips })),
            )
          }
        >
          <Calculator aria-hidden />
          {s === "DRAFT" ? t("computeFirst") : t("compute")}
        </Button>
      ) : null}
      {can.prepare && s === "COMPUTED" ? (
        <Button
          disabled={pending}
          onClick={() =>
            exec(
              () => accountantReviewAction({ runId: run.id }),
              () => done(t("reviewed")),
            )
          }
        >
          <Check aria-hidden />
          {t("accountantReview")}
        </Button>
      ) : null}
      {can.manager && s === "ACCOUNTANT_REVIEWED" ? (
        <Button
          disabled={pending}
          onClick={() =>
            exec(
              () => managerReviewAction({ runId: run.id }),
              () => done(t("reviewed")),
            )
          }
        >
          <Check aria-hidden />
          {t("managerReview")}
        </Button>
      ) : null}
      {can.owner && s === "MANAGER_REVIEWED" ? (
        <Button
          disabled={pending}
          onClick={() =>
            exec(
              () => ownerApproveAction({ runId: run.id }),
              () => done(t("approved")),
            )
          }
        >
          <Check aria-hidden />
          {t("ownerApprove")}
        </Button>
      ) : null}
      {(can.manager || can.owner) && (s === "ACCOUNTANT_REVIEWED" || s === "MANAGER_REVIEWED") ? (
        <Button variant="ghost" onClick={() => setSendingBack(true)}>
          <Undo2 aria-hidden className="rtl:-scale-x-100" />
          {t("sendBack")}
        </Button>
      ) : null}
      {can.prepare && s === "DISPUTE_WINDOW" && windowOver ? (
        <Button
          disabled={pending}
          onClick={() =>
            exec(
              () => lockRunAction({ runId: run.id }),
              () => done(t("locked")),
            )
          }
        >
          <Lock aria-hidden />
          {t("lock")}
        </Button>
      ) : null}
      {can.prepare && s === "LOCKED" ? (
        <Button onClick={() => setPaying(true)}>
          <Wallet aria-hidden />
          {t("markPaid")}
        </Button>
      ) : null}
      {can.prepare && deletable ? (
        <Button variant="ghost" disabled={pending} onClick={() => void remove()}>
          <Trash2 aria-hidden />
          {t("deleteRun")}
        </Button>
      ) : null}
      {confirmDialog}
      {sendingBack ? (
        <TextDialog
          title={t("sendBack")}
          label={t("sendBackHint")}
          onClose={() => setSendingBack(false)}
          submit={(text) => sendBackAction({ runId: run.id, text })}
          onDone={() => (setSendingBack(false), done(t("sentBack")))}
        />
      ) : null}
      {paying ? (
        <PaidDialog
          runId={run.id}
          payoutDate={run.payoutDate}
          onClose={() => setPaying(false)}
          onDone={() => (setPaying(false), done(t("paid")))}
        />
      ) : null}
    </div>
  );
}

function PaidDialog({
  runId,
  payoutDate,
  onClose,
  onDone,
}: {
  runId: string;
  payoutDate: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("payroll");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [date, setDate] = useState(payoutDate ?? "");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("markPaid")}</DialogTitle>
        <DialogDescription>{t("payoutDate")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => markPaidAction({ runId, payoutDate: date || null }), onDone, { inline: true });
          }}
        >
          <Field id="payout" label={t("payoutDate")}>
            <DateInput id="payout" value={date} onValueChange={(v) => setDate(v)} />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("markPaid")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TextDialog({
  title,
  label,
  onClose,
  submit,
  onDone,
  extra,
}: {
  title: string;
  label: string;
  onClose: () => void;
  submit: (text: string) => Promise<import("@/lib/actions/define-action").ActionResult<unknown>>;
  onDone: () => void;
  extra?: React.ReactNode;
}) {
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [text, setText] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{label}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => submit(text.trim()), onDone, { inline: true });
          }}
        >
          {extra}
          <Field id="txt" label={label}>
            <Textarea
              id="txt"
              rows={3}
              required
              minLength={3}
              maxLength={1000}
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

/** Exception-first: payslips with deductions, anomalies or manual lines; the clean ones collapsed. */
export function PayslipList({ runId, payslips }: { runId: string; payslips: RunDetailDTO["payslips"] }) {
  const t = useTranslations("payroll");
  const [showClean, setShowClean] = useState(false);
  const look = payslips.filter((p) => p.hasExceptions || p.pendingDisputes || p.openComments);
  const clean = payslips.filter((p) => !look.includes(p));
  const row = (p: RunDetailDTO["payslips"][number]) => (
    <li key={p.id}>
      <Link
        href={`/payroll/${runId}/payslips/${p.id}`}
        className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-2.5 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem]"
      >
        <span className="min-w-0">
          <span className="block font-medium text-ink-900">{p.name}</span>
          <span className="block text-xs text-ink-500">
            <bdi dir="ltr">{p.code}</bdi>
            {p.jobTitle ? ` · ${p.jobTitle}` : ""}
          </span>
        </span>
        <span className="flex flex-wrap gap-1 max-md:order-last max-md:col-span-2 max-md:empty:hidden">
          {p.anomalies.map((a) => (
            <StatusChip key={a} tone={a === "NEGATIVE_NET" || a === "OPEN_EXCEPTIONS" ? "danger" : "warning"}>
              {t(`anomalies.${a}`)}
            </StatusChip>
          ))}
          {p.pendingDisputes ? (
            <StatusChip tone="gold">
              {t("disputes")} ({p.pendingDisputes})
            </StatusChip>
          ) : null}
          {p.openComments ? <StatusChip tone="info">{t("openComments", { n: p.openComments })}</StatusChip> : null}
          {p.adjusted ? <StatusChip tone="gold">{t("adjusted")}</StatusChip> : null}
        </span>
        <span className="justify-self-end text-sm ltr:text-end rtl:text-start">
          {p.hasDeductions ? <MoneyText value={`-${p.deductions}`} className="block text-xs" /> : null}
          <span className="block font-medium text-ink-900">
            <MoneyText value={p.net} />
          </span>
        </span>
      </Link>
    </li>
  );
  return (
    <section className="space-y-3" aria-labelledby="look-h">
      <h2 id="look-h" className="font-display text-lg text-ink-900">
        {payslips.length === 0 ? t("noPayslips") : look.length ? t("needsLook", { n: look.length }) : t("allClean")}
      </h2>
      {look.length ? (
        <ul className="divide-y divide-ink-100 overflow-clip rounded-card bg-surface shadow-card">{look.map(row)}</ul>
      ) : null}
      {clean.length ? (
        <div className="overflow-clip rounded-card bg-surface shadow-card">
          <button
            type="button"
            className="flex min-h-12 w-full items-center gap-2 px-4 text-start text-ink-700 hover:bg-ink-100"
            aria-expanded={showClean}
            onClick={() => setShowClean((v) => !v)}
          >
            <ChevronDown aria-hidden className={`size-4 transition-transform ${showClean ? "rotate-180" : ""}`} />
            <span className="flex-1">{t("clean", { n: clean.length })}</span>
            <span className="text-sm text-ink-500">{showClean ? t("hideClean") : t("showClean")}</span>
          </button>
          {showClean ? <ul className="divide-y divide-ink-100 border-t border-ink-100">{clean.map(row)}</ul> : null}
        </div>
      ) : null}
    </section>
  );
}

export function Comments({
  runId,
  payslipId,
  comments,
  canComment,
  canResolve,
  lines,
}: {
  runId: string;
  payslipId?: string;
  /** The payslip's lines, so a comment about one line says which. */
  lines?: { lineKey: string; label: string }[];
  comments: {
    id: string;
    text: string;
    role: string;
    author: string;
    at: string;
    resolved: boolean;
    lineKey?: string | null;
  }[];
  canComment: boolean;
  canResolve: boolean;
}) {
  const t = useTranslations("payroll");
  const tr = useTranslations("roles");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [text, setText] = useState("");
  return (
    <section
      className="space-y-3 rounded-card bg-surface p-4 shadow-card md:p-6"
      aria-labelledby={`c-${payslipId ?? runId}`}
    >
      <h2 id={`c-${payslipId ?? runId}`} className="font-display text-lg text-ink-900">
        {t("comments")}
      </h2>
      {comments.length === 0 ? <p className="text-sm text-ink-500">{t("noComments")}</p> : null}
      <ul className="space-y-2">
        {comments.map((c) => (
          <li
            key={c.id}
            className={`rounded-2xl p-3 ${c.resolved ? "bg-ink-100 text-ink-500" : "bg-gold-50 text-ink-900"}`}
          >
            <p className="text-xs text-ink-500">
              {c.author} · {tr(c.role)} · <DateText value={c.at} />
              {c.resolved ? ` · ${t("resolved")}` : ""}
            </p>
            {c.lineKey ? (
              <p className="text-sm font-medium">
                {t("commentOn", { label: lines?.find((l) => l.lineKey === c.lineKey)?.label ?? t("removedLine") })}
              </p>
            ) : null}
            <p className="whitespace-pre-line">{c.text}</p>
            {canResolve && !c.resolved ? (
              <Button
                size="sm"
                variant="ghost"
                className="mt-1 min-h-11"
                disabled={pending}
                onClick={() =>
                  run(
                    () => resolveCommentAction({ commentId: c.id }),
                    () => router.refresh(),
                  )
                }
              >
                <Check aria-hidden />
                {t("resolve")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {canComment ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addCommentAction({ runId, payslipId: payslipId ?? null, text: text.trim() }),
              () => (setText(""), router.refresh()),
              { inline: true },
            );
          }}
        >
          <Field id={`ct-${payslipId ?? runId}`} label={t("addComment")} className="flex-1">
            <Textarea
              id={`ct-${payslipId ?? runId}`}
              rows={2}
              maxLength={1000}
              placeholder={t("commentPlaceholder")}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <Button
            type="submit"
            variant="tonal"
            size="lg"
            className="h-12"
            loading={pending}
            disabled={text.trim().length < 2}
            aria-label={t("send")}
          >
            <Send aria-hidden className="rtl:-scale-x-100" />
          </Button>
        </form>
      ) : null}
      <InlineError error={error} />
    </section>
  );
}

export function Disputes({
  disputes,
  canResolve,
  locked,
  runId,
}: {
  disputes: RunDetailDTO["disputes"];
  canResolve: boolean;
  locked: boolean;
  /** On the run page each dispute opens its payslip and evidence. */
  runId?: string;
}) {
  const t = useTranslations("payroll");
  const [answering, setAnswering] = useState<RunDetailDTO["disputes"][number] | null>(null);
  const router = useRouter();
  return (
    <section id="disputes" className="scroll-mt-20 space-y-3" aria-labelledby="disputes-h">
      <h2 id="disputes-h" className="font-display text-lg text-ink-900">
        {t("disputes")}
      </h2>
      {disputes.length === 0 ? <p className="text-sm text-ink-500">{t("noDisputes")}</p> : null}
      <ul className="divide-y divide-ink-100 rounded-card bg-surface shadow-card">
        {disputes.map((d) => (
          <li key={d.id} className="flex flex-wrap items-start gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink-900">
                {runId ? (
                  <Link
                    href={`/payroll/${runId}/payslips/${d.payslipId}`}
                    className="inline-flex min-h-11 items-center underline underline-offset-4"
                    aria-label={t("openPayslipOf", { name: d.employee })}
                  >
                    {d.employee}
                  </Link>
                ) : (
                  d.employee
                )}
                {d.line ? (
                  <>
                    {" · "}
                    {d.line.label} · <MoneyText value={d.line.amount} />
                  </>
                ) : null}
              </p>
              <p className="text-sm text-ink-700">{d.reason}</p>
              {d.resolution ? (
                <p className="text-sm text-ink-500">
                  {t("reply")}: {d.resolution}
                </p>
              ) : null}
            </div>
            <StatusChip tone={d.status === "PENDING" ? "warning" : d.outcome === "REJECTED" ? "neutral" : "success"}>
              {d.outcome ? t(`outcomes.${d.outcome}`) : t("disputePending")}
            </StatusChip>
            {canResolve && d.status === "PENDING" ? (
              <Button size="sm" className="min-h-11" onClick={() => setAnswering(d)}>
                {t("decide")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {answering ? (
        <ResolveDialog
          d={answering}
          locked={locked}
          onClose={() => setAnswering(null)}
          onDone={() => (setAnswering(null), router.refresh())}
        />
      ) : null}
    </section>
  );
}

function ResolveDialog({
  d,
  locked,
  onClose,
  onDone,
}: {
  d: RunDetailDTO["disputes"][number];
  locked: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("payroll");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [outcome, setOutcome] = useState<"ADJUSTED" | "CARRIED" | "REJECTED">(locked ? "CARRIED" : "ADJUSTED");
  const [amount, setAmount] = useState(d.line?.amount ?? "");
  const [reply, setReply] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("decideTitle")}</DialogTitle>
        <DialogDescription>
          {d.employee} — {d.reason}
        </DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                resolveDisputeAction({
                  disputeId: d.id,
                  outcome,
                  amount: outcome === "REJECTED" ? null : normalizeNumberInput(amount),
                  reply: reply.trim(),
                }),
              () => (toast.success(t(`outcomes.${outcome}`)), onDone()),
              { inline: true },
            );
          }}
        >
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-ink-900">{t("outcome")}</legend>
            {(["ADJUSTED", "CARRIED", "REJECTED"] as const).map((o) =>
              o === "ADJUSTED" && (locked || !d.line) ? null : o === "CARRIED" && !d.line ? null : (
                <label key={o} className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    name="outcome"
                    className="size-5 accent-ink-950"
                    checked={outcome === o}
                    onChange={() => setOutcome(o)}
                  />
                  <span>{o === "ADJUSTED" ? t("adjust") : o === "CARRIED" ? t("carry") : t("rejectDispute")}</span>
                </label>
              ),
            )}
          </fieldset>
          {outcome !== "REJECTED" ? (
            <Field id="dis-amount" label={t("correctAmount")}>
              <Input
                id="dis-amount"
                inputMode="decimal"
                dir="ltr"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
          ) : null}
          <Field id="dis-reply" label={t("reply")}>
            <Textarea
              id="dis-reply"
              rows={3}
              required
              minLength={3}
              maxLength={1000}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("sendReply")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
