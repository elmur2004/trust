"use client";
import { Check, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { cancelOvertimeAction, decideOvertimeAction, requestOvertimeAction } from "../actions";
import { TextDialog } from "./run";

type Row = {
  id: string;
  workDate: string;
  minutes: number;
  reason: string;
  status: string;
  note: string | null;
  employee: { id: string; name: string };
  own: boolean;
  mine: boolean;
  frozen: boolean;
};
const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", CANCELLED: "neutral" } as const;

export function OvertimeBoard({
  rows,
  employees,
  canRequest,
  canDecide,
  isOwner,
  today,
}: {
  rows: Row[];
  employees: { id: string; name: string }[];
  canRequest: boolean;
  canDecide: boolean;
  isOwner: boolean;
  today: string;
}) {
  const t = useTranslations("overtime");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const [takingBack, setTakingBack] = useState<Row | null>(null);
  const [ask, confirmDialog] = useConfirm();
  const cancel = async (r: Row) => {
    const ok = await ask({
      title: t("cancelTitle"),
      body: t("cancelBody", { name: r.employee.name, minutes: r.minutes }),
      action: t("cancel"),
      danger: true,
    });
    if (ok)
      run(
        () => cancelOvertimeAction({ requestId: r.id }),
        () => (toast.success(t("cancelled")), router.refresh()),
      );
  };
  return (
    <div className="space-y-4">
      {canRequest ? (
        <Button onClick={() => setOpen(true)}>
          <Plus aria-hidden />
          {t("new")}
        </Button>
      ) : null}
      {rows.length === 0 ? <p className="text-sm text-ink-500">{t("empty")}</p> : null}
      <ul className="divide-y divide-ink-100 rounded-card bg-surface shadow-card">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink-900">
                {r.employee.name} · <DateText value={r.workDate} /> · <bdi dir="ltr">{r.minutes}</bdi> {t("minutes")}
              </p>
              <p className="text-sm text-ink-500">
                {r.reason}
                {r.note ? ` · ${r.note}` : ""}
              </p>
            </div>
            <StatusChip tone={TONE[r.status as keyof typeof TONE] ?? "neutral"}>{t(`statuses.${r.status}`)}</StatusChip>
            {canDecide && r.status === "PENDING" ? (
              r.own ? (
                <span className="text-xs text-ink-500">{t("yours")}</span>
              ) : r.mine && !isOwner ? (
                <span className="text-xs text-ink-500">{t("recordedByYou")}</span>
              ) : (
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    className="min-h-11"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => decideOvertimeAction({ requestId: r.id, decision: "APPROVED" }),
                        () => (toast.success(t("decided")), router.refresh()),
                      )
                    }
                  >
                    <Check aria-hidden />
                    {t("approve")}
                  </Button>
                  <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setRejecting(r)}>
                    <X aria-hidden />
                    {t("reject")}
                  </Button>
                </div>
              )
            ) : null}
            {canRequest && r.mine && r.status === "PENDING" && !r.frozen ? (
              <Button size="sm" variant="ghost" className="min-h-11" disabled={pending} onClick={() => void cancel(r)}>
                {t("cancel")}
              </Button>
            ) : null}
            {canDecide && r.status === "APPROVED" && !r.frozen && (!r.own || isOwner) ? (
              <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setTakingBack(r)}>
                {t("takeBack")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {confirmDialog}
      {takingBack ? (
        <TextDialog
          title={t("takeBack")}
          label={t("takeBackReason")}
          onClose={() => setTakingBack(null)}
          submit={(reason) => cancelOvertimeAction({ requestId: takingBack.id, reason })}
          onDone={() => (setTakingBack(null), toast.success(t("cancelled")), router.refresh())}
        />
      ) : null}
      {open ? (
        <RequestDialog
          employees={employees}
          today={today}
          onClose={() => setOpen(false)}
          onDone={() => (setOpen(false), router.refresh())}
        />
      ) : null}
      {rejecting ? (
        <TextDialog
          title={t("reject")}
          label={t("rejectNote")}
          onClose={() => setRejecting(null)}
          submit={(note) => decideOvertimeAction({ requestId: rejecting.id, decision: "REJECTED", note })}
          onDone={() => (setRejecting(null), toast.success(t("decided")), router.refresh())}
        />
      ) : null}
    </div>
  );
}

function RequestDialog({
  employees,
  today,
  onClose,
  onDone,
}: {
  employees: { id: string; name: string }[];
  today: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("overtime");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState({ employeeId: employees[0]?.id ?? "", workDate: today, minutes: "", reason: "" });
  const [cmid] = useState(() => crypto.randomUUID());
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("new")}</DialogTitle>
        <DialogDescription>{t("hint")}</DialogDescription>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                requestOvertimeAction({
                  employeeId: f.employeeId,
                  workDate: f.workDate,
                  minutes: Number(normalizeNumberInput(f.minutes)),
                  reason: f.reason.trim(),
                  clientMutationId: cmid,
                }),
              () => (toast.success(t("saved")), onDone()),
              { inline: true },
            );
          }}
        >
          <Field id="ot-emp" label={t("employee")} className="sm:col-span-2">
            <NativeSelect id="ot-emp" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="ot-date" label={t("date")}>
            <DateInput
              id="ot-date"
              max={today}
              required
              value={f.workDate}
              onValueChange={(v) => setF({ ...f, workDate: v })}
            />
          </Field>
          <Field id="ot-min" label={t("minutes")}>
            <Input
              id="ot-min"
              inputMode="numeric"
              dir="ltr"
              required
              value={f.minutes}
              onChange={(e) => setF({ ...f, minutes: e.target.value })}
            />
          </Field>
          <Field id="ot-reason" label={t("reason")} className="sm:col-span-2">
            <Textarea
              id="ot-reason"
              rows={2}
              required
              minLength={3}
              maxLength={500}
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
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
              {t("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
