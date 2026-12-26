"use client";
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { dmy } from "@/lib/time";
import { addLeaveAction, deleteLeaveAction } from "../actions";
import type { LeaveRow } from "../repo";
import { LEAVE_TYPES, type LeaveType } from "../rules";

/** Employee page: leave and missions, for a day or a range. */
export function LeaveCard({
  employeeId,
  leaves,
  canManage,
  today,
}: {
  employeeId: string;
  leaves: LeaveRow[];
  canManage: boolean;
  today: string;
}) {
  const t = useTranslations("attendance");
  const router = useRouter();
  const { run } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const [adding, setAdding] = useState(false);
  const range = (l: LeaveRow) => (l.from === l.to ? dmy(l.from) : `${dmy(l.from)} – ${dmy(l.to)}`);
  const remove = async (l: LeaveRow) => {
    const yes = await ask({
      title: t("leave.deleteTitle", { type: t(`leaveTypes.${l.type}`), range: range(l) }),
      body: t("leave.deleteBody"),
      action: t("leave.delete"),
      danger: true,
    });
    if (yes)
      run(
        () => deleteLeaveAction({ leaveId: l.id }),
        () => {
          toast.success(t("leave.deleted"));
          router.refresh();
        },
      );
  };
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg text-ink-900">{t("leave.title")}</h2>
        {canManage ? (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            {t("leave.add")}
          </Button>
        ) : null}
      </div>
      {leaves.length === 0 ? (
        <p className="text-sm text-ink-500">{t("leave.empty")}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {leaves.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusChip tone="info">{t(`leaveTypes.${l.type}`)}</StatusChip>
                  <bdi dir="ltr" className="tabular">
                    {range(l)}
                  </bdi>
                </p>
                {l.note ? <p className="text-xs text-ink-500">{l.note}</p> : null}
                {l.locked ? <p className="text-xs text-ink-500">{t("leave.locked")}</p> : null}
              </div>
              {canManage && !l.locked ? (
                <Button
                  size="icon"
                  variant="quiet-danger"
                  aria-label={`${t("leave.delete")}: ${range(l)}`}
                  onClick={() => remove(l)}
                >
                  <Trash2 aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
      {adding ? <LeaveDialog employeeId={employeeId} today={today} onClose={() => setAdding(false)} /> : null}
    </Card>
  );
}

function LeaveDialog({ employeeId, today, onClose }: { employeeId: string; today: string; onClose: () => void }) {
  const t = useTranslations("attendance");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [type, setType] = useState<LeaveType>("ANNUAL");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [note, setNote] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("leave.add")}</DialogTitle>
        <DialogDescription>{t("leave.hint")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addLeaveAction({ employeeId, type, from, to, note: note || null }),
              () => {
                toast.success(t("leave.added"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="lv-type" label={t("leave.type")}>
            <NativeSelect id="lv-type" value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
              {LEAVE_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`leaveTypes.${k}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="lv-from" label={t("leave.from")}>
              <DateInput
                id="lv-from"
                value={from}
                required
                onValueChange={(v) => {
                  setFrom(v);
                  if (v && to < v) setTo(v);
                }}
              />
            </Field>
            <Field id="lv-to" label={t("leave.to")}>
              <DateInput id="lv-to" value={to} min={from || undefined} required onValueChange={setTo} />
            </Field>
          </div>
          <Field id="lv-note" label={`${tc("notes")} (${tc("optional")})`}>
            <Input id="lv-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("leave.save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
