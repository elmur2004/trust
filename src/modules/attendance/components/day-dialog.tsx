"use client";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { TimeInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useActionRunner, useErrorText } from "@/lib/actions/use-action";
import { cairoHm, dmy } from "@/lib/time";
import { attendanceDayAction, cancelManualDayAction, saveManualDayAction } from "../actions";
import type { DayDetail } from "../repo";

export interface DayKey {
  employeeId: string;
  workDate: string;
}

/** "8:05" from minutes, for worked and travel time. */
export const hoursOf = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

function useTime() {
  const locale = useLocale();
  const f = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });
  return (iso: string | null) => (iso ? f.format(new Date(iso)) : "—");
}

/** One person's day: times, sites, punches, exceptions, and the office's correction of it. */
export function DayDialog({
  day,
  canManage,
  isOwner,
  onClose,
}: {
  day: DayKey;
  canManage: boolean;
  isOwner: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("attendance");
  const tc = useTranslations("common");
  const errorText = useErrorText();
  const router = useRouter();
  const [detail, setDetail] = useState<DayDetail | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await attendanceDayAction({ employeeId: day.employeeId, workDate: day.workDate });
    if (r.ok) setDetail(r.data);
    else setFailed(errorText(r));
  }, [day.employeeId, day.workDate, errorText]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set after the server answers
    void load();
  }, [load]);
  const changed = () => {
    void load();
    router.refresh();
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{detail ? detail.employee.fullName : t("day.title")}</DialogTitle>
        <DialogDescription>
          {t("day.title")} <bdi dir="ltr">{dmy(day.workDate)}</bdi>
        </DialogDescription>
        <InlineError error={failed} />
        {!detail && !failed ? <Skeleton className="mt-4 h-40 w-full rounded-2xl" /> : null}
        {detail ? (
          <DayBody detail={detail} canWrite={canManage && (!detail.own || isOwner)} onChanged={changed} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DayBody({ detail, canWrite, onChanged }: { detail: DayDetail; canWrite: boolean; onChanged: () => void }) {
  const t = useTranslations("attendance");
  const time = useTime();
  const d = detail.day;
  const facts: [string, string][] = d
    ? [
        [t("day.in"), time(d.firstIn)],
        [t("day.out"), time(d.lastOut)],
        [t("day.worked"), hoursOf(d.workedMinutes)],
        [t("day.late"), t("day.minutes", { m: d.lateMinutes })],
        [t("day.early"), t("day.minutes", { m: d.earlyLeaveMinutes })],
        [t("day.travel"), t("day.minutes", { m: d.travelMinutes })],
        [t("day.source"), d.firstIn || d.lastOut ? t(`sources.${d.source}`) : "—"],
      ]
    : [];
  return (
    <div className="mt-4 space-y-4 text-sm">
      {d ? (
        <>
          <StatusChip tone={d.status === "ABSENT" ? "danger" : d.status === "PRESENT" ? "success" : "info"}>
            {t(`dayStatus.${d.status}`)}
          </StatusChip>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-ink-500">{label}</dt>
                <dd className="text-ink-900 tabular">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="text-ink-500">{t("sheet.noData")}</p>
      )}
      {detail.leave ? (
        <p className="text-ink-700">
          {t(`leaveTypes.${detail.leave.type}`)}
          {detail.leave.note ? ` · ${detail.leave.note}` : ""}
        </p>
      ) : null}
      {detail.sessions.length ? (
        <section>
          <h3 className="font-medium text-ink-900">{t("day.sites")}</h3>
          <ul>
            {detail.sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 py-1">
                <span>{s.site}</span>
                <span className="tabular">
                  {time(s.in)} – {time(s.out)}
                  {s.autoClosed ? <span className="ms-1 text-xs text-warning-700">{t("board.autoClosed")}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {detail.punches.length ? (
        <section>
          <h3 className="font-medium text-ink-900">{t("day.punches")}</h3>
          <ul className="flex flex-wrap gap-2">
            {detail.punches.map((p) => (
              <li key={p.id} className={p.duplicate ? "text-ink-500" : "text-ink-900"}>
                <span className="tabular">{time(p.at)}</span>
                {p.direction === "IN" || p.direction === "OUT" ? ` ${t(`day.direction.${p.direction}`)}` : ""}
                {p.duplicate ? ` (${t("day.duplicate")})` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {detail.exceptions.length ? (
        <section>
          <h3 className="font-medium text-ink-900">{t("day.exceptions")}</h3>
          <ul>
            {detail.exceptions.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-1">
                <span>{t(`kinds.${e.kind}`)}</span>
                <span className="text-ink-500">{t(`exceptions.statuses.${e.status}`)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {detail.manual ? (
        <ManualNote manual={detail.manual} canWrite={canWrite && !detail.locked} onDone={onChanged} />
      ) : null}
      {detail.locked ? (
        <p className="rounded-xl bg-warning-50 p-3 text-warning-700">{t("day.locked")}</p>
      ) : canWrite && detail.notCorrectable ? (
        <p className="text-ink-500">{t(`day.${detail.notCorrectable}`)}</p>
      ) : canWrite ? (
        <ManualForm key={detail.manual?.id ?? "new"} detail={detail} onDone={onChanged} />
      ) : null}
    </div>
  );
}

function ManualNote({
  manual,
  canWrite,
  onDone,
}: {
  manual: NonNullable<DayDetail["manual"]>;
  canWrite: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("attendance");
  const { run, pending, error } = useActionRunner();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <section className="space-y-2 rounded-xl bg-info-50 p-3">
      <p className="text-ink-900">{t("day.correctedBy", { name: manual.by, date: dmy(new Date(manual.at)) })}</p>
      <p className="text-ink-700">{manual.reason}</p>
      {canWrite && !cancelling ? (
        <Button size="sm" variant="quiet-danger" onClick={() => setCancelling(true)}>
          {t("day.cancelCorrection")}
        </Button>
      ) : null}
      {cancelling ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => cancelManualDayAction({ manualId: manual.id, reason }),
              () => {
                toast.success(t("day.cancelled"));
                onDone();
              },
              { inline: true },
            );
          }}
        >
          <Field id="md-cancel" label={t("day.cancelReason")}>
            <Input
              id="md-cancel"
              autoFocus
              required
              minLength={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <Button type="submit" size="sm" variant="danger" loading={pending}>
            {t("day.cancelCorrection")}
          </Button>
        </form>
      ) : null}
    </section>
  );
}

function ManualForm({ detail, onDone }: { detail: DayDetail; onDone: () => void }) {
  const t = useTranslations("attendance");
  const { run, pending, error } = useActionRunner();
  const start = detail.manual?.inAt ?? detail.day?.firstIn;
  const end = detail.manual?.outAt ?? detail.day?.lastOut;
  const [inTime, setIn] = useState(start ? cairoHm(start) : "");
  const [outTime, setOut] = useState(end ? cairoHm(end) : "");
  const [reason, setReason] = useState("");
  return (
    <form
      className="space-y-3 border-t border-ink-100 pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveManualDayAction({
              employeeId: detail.employee.id,
              workDate: detail.workDate,
              inTime,
              outTime: outTime || null,
              reason,
            }),
          () => {
            toast.success(t("day.saved"));
            setReason("");
            onDone();
          },
          { inline: true },
        );
      }}
    >
      <h3 className="font-medium text-ink-900">{t("day.correct")}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="md-in" label={t("day.in")}>
          <TimeInput id="md-in" label={t("day.in")} required value={inTime} onValueChange={setIn} />
        </Field>
        <Field id="md-out" label={t("day.out")}>
          <TimeInput id="md-out" label={t("day.out")} value={outTime} onValueChange={setOut} />
        </Field>
      </div>
      <Field id="md-reason" label={t("day.reason")}>
        <Textarea
          id="md-reason"
          rows={2}
          required
          minLength={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      <InlineError error={error} />
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          {t("day.save")}
        </Button>
      </div>
    </form>
  );
}
