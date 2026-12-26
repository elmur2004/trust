"use client";
import { CalendarClock, Lock, RefreshCw, Unlock, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { formatEGP } from "@/lib/money";
import { cairoDmy } from "@/lib/time";
import {
  dismissSuggestionAction,
  evaluateLocksAction,
  lockPortalAction,
  overrideAction,
  unlockPortalAction,
} from "../actions";
import { overrideRange } from "../rules";
import { ReasonDialog } from "./payments";

export interface SuggestionRow {
  id: string;
  rule: "NEGATIVE_POSITION" | "OVERDUE_INVOICE" | "MANUAL";
  detail: Record<string, string | number | null>;
  invoiceId: string | null;
  project: { id: string; name: string; code: string };
  invoices: { id: string; number: string | null; open: string }[];
}

export interface LockRow {
  id: string;
  rule: string;
  lockedAt: string;
  overrideUntil: string | null;
  message: string | null;
  project: { id: string; name: string; code: string };
  invoiceNumber: string | null;
  open: string | null;
}

export function LockBoard({
  suggestions,
  locks,
  canLock,
  today,
  overrideMaxDays,
}: {
  suggestions: SuggestionRow[];
  locks: LockRow[];
  canLock: boolean;
  today: string;
  overrideMaxDays: number;
}) {
  const t = useTranslations("locks");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [locking, setLocking] = useState<SuggestionRow | null>(null);
  const [dismissing, setDismissing] = useState<SuggestionRow | null>(null);
  const [unlocking, setUnlocking] = useState<LockRow | null>(null);
  const [overriding, setOverriding] = useState<LockRow | null>(null);
  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="sug-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sug-h" className="font-display text-lg text-ink-900">
            {t("suggestions")}
          </h2>
          {canLock ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                run(
                  () => evaluateLocksAction({}),
                  () => (toast.success(t("evaluated")), router.refresh()),
                )
              }
            >
              <RefreshCw aria-hidden />
              {t("runNow")}
            </Button>
          ) : null}
        </div>
        {suggestions.length === 0 ? <p className="text-sm text-ink-500">{t("empty")}</p> : null}
        <div className="grid gap-3 md:grid-cols-2">
          {suggestions.map((s) => (
            <Card key={s.id} className="space-y-2" aria-label={`${s.project.name} — ${t(`rules.${s.rule}`)}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-ink-900">{s.project.name}</p>
                <StatusChip tone={s.rule === "NEGATIVE_POSITION" ? "danger" : "warning"}>
                  {t(`rules.${s.rule}`)}
                </StatusChip>
              </div>
              <p className="text-sm text-ink-700">
                {s.rule === "NEGATIVE_POSITION" ? (
                  <>
                    {t("positionLabel")} <MoneyText value={String(s.detail.position ?? "0")} />
                  </>
                ) : (
                  <>
                    <bdi dir="ltr">{String(s.detail.invoiceNumber ?? "")}</bdi> ·{" "}
                    {t("daysOverdue", { n: Number(s.detail.daysOverdue ?? 0) })} ·{" "}
                    <MoneyText value={String(s.detail.open ?? "0")} />
                  </>
                )}
              </p>
              {canLock ? (
                <div className="flex flex-wrap justify-between gap-2 pt-1">
                  <Button size="sm" variant="tonal" onClick={() => setLocking(s)}>
                    <Lock aria-hidden />
                    {t("lock")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDismissing(s)}>
                    <X aria-hidden />
                    {t("dismiss")}
                  </Button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="locks-h">
        <h2 id="locks-h" className="font-display text-lg text-ink-900">
          {t("active")}
        </h2>
        {locks.length === 0 ? <p className="text-sm text-ink-500">{t("noActive")}</p> : null}
        <ul className="divide-y divide-ink-100 rounded-card bg-surface shadow-card">
          {locks.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink-900">{l.project.name}</p>
                <p className="text-xs text-ink-500">
                  {t(`rules.${l.rule}`)} · {t("since", { date: cairoDmy(l.lockedAt) })}
                  {l.invoiceNumber ? (
                    <>
                      {" · "}
                      <bdi dir="ltr">{l.invoiceNumber}</bdi>
                    </>
                  ) : null}
                </p>
                {l.overrideUntil ? (
                  <StatusChip tone="gold">{t("overrideActive", { date: cairoDmy(l.overrideUntil) })}</StatusChip>
                ) : null}
              </div>
              {l.open ? <MoneyText value={l.open} /> : null}
              {canLock ? (
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setOverriding(l)}>
                    <CalendarClock aria-hidden />
                    {t("override")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setUnlocking(l)}>
                    <Unlock aria-hidden />
                    {t("unlock")}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {locking ? (
        <LockDialog
          project={locking.project}
          invoices={locking.invoices}
          invoiceId={locking.invoiceId}
          suggestionId={locking.id}
          onClose={() => setLocking(null)}
        />
      ) : null}
      {dismissing ? (
        <ReasonDialog
          title={t("dismiss")}
          label={t("dismissReason")}
          done={t("dismissed")}
          tone="primary"
          onClose={() => setDismissing(null)}
          onSubmit={(reason) => dismissSuggestionAction({ suggestionId: dismissing.id, reason })}
        />
      ) : null}
      {unlocking ? (
        <ReasonDialog
          title={t("unlock")}
          label={t("unlockReason")}
          done={t("unlocked")}
          tone="primary"
          onClose={() => setUnlocking(null)}
          onSubmit={(reason) => unlockPortalAction({ projectId: unlocking.project.id, reason })}
        />
      ) : null}
      {overriding ? (
        <OverrideDialog
          l={overriding}
          range={overrideRange(today, overrideMaxDays)}
          onClose={() => setOverriding(null)}
        />
      ) : null}
    </div>
  );
}

/** Lock a portal: from a suggestion, or by hand from the project's finance tab (then a reason is asked). */
export function LockDialog({
  project,
  invoices,
  invoiceId: suggested,
  suggestionId,
  onClose,
}: {
  project: { id: string; name: string };
  invoices: { id: string; number: string | null; open: string }[];
  invoiceId?: string | null;
  suggestionId?: string;
  onClose: () => void;
}) {
  const t = useTranslations("locks");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [invoiceId, setInvoiceId] = useState(suggested ?? invoices[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [postCard, setPostCard] = useState(true);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("lockTitle", { project: project.name })}</DialogTitle>
        <DialogDescription>{t("subtitle")}</DialogDescription>
        {invoices.length === 0 ? (
          <p className="mt-4 text-sm text-warning-700">{t("noInvoice")}</p>
        ) : (
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  lockPortalAction({
                    projectId: project.id,
                    invoiceId,
                    suggestionId: suggestionId ?? null,
                    reason: reason || null,
                    message: message || null,
                    postCard,
                  }),
                () => (toast.success(t("lockedDone")), onClose(), router.refresh()),
                { inline: true },
              );
            }}
          >
            <Field id="lk-inv" label={t("invoice")}>
              <NativeSelect id="lk-inv" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
                {invoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {`‎${i.number ?? ""} — ${formatEGP(i.open)}`}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {suggestionId ? null : (
              <Field id="lk-reason" label={t("lockReason")} hint={t("lockReasonHint")}>
                <Input
                  id="lk-reason"
                  required
                  minLength={3}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
            )}
            <Field id="lk-msg" label={t("message")}>
              <Textarea
                id="lk-msg"
                rows={2}
                maxLength={500}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </Field>
            <label className="flex min-h-11 items-center gap-2">
              <Checkbox checked={postCard} onChange={(e) => setPostCard(e.target.checked)} />
              <span className="text-sm text-ink-900">{t("postCard")}</span>
            </label>
            <InlineError error={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                <Lock aria-hidden />
                {t("lock")}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function OverrideDialog({
  l,
  range,
  onClose,
}: {
  l: LockRow;
  range: { min: string; max: string };
  onClose: () => void;
}) {
  const t = useTranslations("locks");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [until, setUntil] = useState(l.overrideUntil?.slice(0, 10) ?? "");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("override")}</DialogTitle>
        <DialogDescription>{l.project.name}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => overrideAction({ projectId: l.project.id, until: until || null }),
              () => (toast.success(t("overrideSet")), onClose(), router.refresh()),
              {
                inline: true,
              },
            );
          }}
        >
          <Field id="ov-until" label={t("overrideUntil")}>
            <DateInput id="ov-until" min={range.min} max={range.max} value={until} onValueChange={(v) => setUntil(v)} />
          </Field>
          <InlineError error={error} />
          <div className="flex flex-wrap justify-end gap-2">
            {l.overrideUntil ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  run(
                    () => overrideAction({ projectId: l.project.id, until: null }),
                    () => (onClose(), router.refresh()),
                  )
                }
              >
                {t("overrideClear")}
              </Button>
            ) : null}
            <Button type="submit" loading={pending} disabled={!until}>
              {tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
