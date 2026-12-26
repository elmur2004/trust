"use client";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput, TimeInput } from "@/components/ui/date-input";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { dmy } from "@/lib/time";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import {
  addHolidayAction,
  createScheduleAction,
  deleteScheduleAction,
  removeHolidayAction,
  saveScheduleAction,
} from "../actions";

type Holiday = { id: string; date: string; name: string };
type Schedule = {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  weekendDays: number[];
  employees: number;
};

export function CalendarEditor({ holidays, schedules }: { holidays: Holiday[]; schedules: Schedule[] }) {
  const t = useTranslations("settings.calendar");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const [d, setD] = useState("");
  const [n, setN] = useState("");
  const remove = async (h: Holiday) => {
    const ok = await ask({
      title: t("removeTitle"),
      body: t("removeBody", { name: h.name, date: dmy(h.date) }),
      action: t("remove"),
      danger: true,
    });
    if (ok)
      run(
        () => removeHolidayAction({ holidayId: h.id }),
        () => (toast.success(t("removed")), router.refresh()),
      );
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-3">
        <h2 className="font-display text-lg text-ink-900">{t("holidays")}</h2>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addHolidayAction({ date: d, name: n.trim() }),
              () => (setD(""), setN(""), toast.success(t("added")), router.refresh()),
              {
                inline: true,
              },
            );
          }}
        >
          <Field id="hol-date" label={t("date")} className="w-44 max-w-full">
            <DateInput id="hol-date" required value={d} onValueChange={(v) => setD(v)} />
          </Field>
          <Field id="hol-name" label={t("name")} className="min-w-40 flex-1">
            <Input
              id="hol-name"
              required
              minLength={2}
              maxLength={80}
              value={n}
              onChange={(e) => setN(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="tonal" loading={pending} className="min-h-11">
            <Plus aria-hidden />
            {t("add")}
          </Button>
        </form>
        <InlineError error={error} />
        {holidays.length === 0 ? <p className="text-sm text-ink-500">{t("noHolidays")}</p> : null}
        <ul className="divide-y divide-ink-100 text-sm">
          {holidays.map((h) => (
            <li key={h.id} className="flex items-center gap-2 py-2">
              <bdi dir="ltr" className="w-24 text-ink-500">
                {dmy(h.date)}
              </bdi>
              <span className="min-w-0 flex-1 text-ink-900">{h.name}</span>
              <Button
                size="icon"
                variant="ghost"
                className="size-11"
                aria-label={`${t("remove")} — ${h.name}`}
                onClick={() => void remove(h)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        {confirmDialog}
      </Card>
      <div className="space-y-4">
        <h2 className="font-display text-lg text-ink-900">{t("schedules")}</h2>
        {schedules.map((s) => (
          <ScheduleCard key={s.id} s={s} />
        ))}
        {/* a new key after each addition empties the form */}
        <ScheduleCard key={`new-${schedules.length}`} />
      </div>
    </div>
  );
}

const DAYS = [6, 0, 1, 2, 3, 4, 5]; // Saturday first, as in Egypt

/** Edits one schedule, or adds a new one when `s` is not given. */
function ScheduleCard({ s }: { s?: Schedule }) {
  const t = useTranslations("settings.calendar");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const id = s?.id ?? "new";
  const [f, setF] = useState({
    name: s?.name ?? "",
    startTime: s?.startTime ?? "09:00",
    endTime: s?.endTime ?? "17:00",
    grace: String(s?.graceMinutes ?? 15),
    weekend: s?.weekendDays ?? [5],
  });
  const remove = async () => {
    if (!s) return;
    const ok = await ask({
      title: t("deleteScheduleTitle", { name: s.name }),
      body: t("deleteScheduleBody"),
      action: t("deleteSchedule"),
      danger: true,
    });
    if (ok)
      run(
        () => deleteScheduleAction({ scheduleId: s.id }),
        () => (toast.success(t("scheduleDeleted")), router.refresh()),
      );
  };
  return (
    <Card className="space-y-3">
      <h3 className="font-display text-lg text-ink-900">
        {s ? (
          <>
            {s.name} <span className="text-sm text-ink-500">· {t("employees", { n: s.employees })}</span>
          </>
        ) : (
          t("newSchedule")
        )}
      </h3>
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          const body = {
            name: f.name.trim(),
            startTime: f.startTime,
            endTime: f.endTime,
            graceMinutes: Number(normalizeNumberInput(f.grace) || "0"),
            weekendDays: f.weekend,
          };
          if (s)
            run(
              () => saveScheduleAction({ scheduleId: s.id, ...body }),
              () => (toast.success(t("saved")), router.refresh()),
              { inline: true },
            );
          else
            run(
              () => createScheduleAction(body),
              () => (toast.success(t("scheduleAdded")), router.refresh()),
              { inline: true },
            );
        }}
      >
        <Field id={`nm-${id}`} label={t("scheduleName")} className="sm:col-span-3">
          <Input
            id={`nm-${id}`}
            required
            minLength={2}
            maxLength={60}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </Field>
        <Field id={`st-${id}`} label={t("start")}>
          <TimeInput
            id={`st-${id}`}
            label={t("start")}
            required
            value={f.startTime}
            onValueChange={(v) => setF({ ...f, startTime: v })}
          />
        </Field>
        <Field id={`en-${id}`} label={t("end")}>
          <TimeInput
            id={`en-${id}`}
            label={t("end")}
            required
            value={f.endTime}
            onValueChange={(v) => setF({ ...f, endTime: v })}
          />
        </Field>
        <Field id={`gr-${id}`} label={t("grace")}>
          <Input
            id={`gr-${id}`}
            inputMode="numeric"
            dir="ltr"
            value={f.grace}
            onChange={(e) => setF({ ...f, grace: e.target.value })}
          />
        </Field>
        <fieldset className="sm:col-span-3">
          <legend className="mb-1 text-sm font-medium text-ink-900">{t("weekend")}</legend>
          <div className="flex flex-wrap gap-1">
            {DAYS.map((d) => (
              <label key={d} className="flex min-h-11 items-center gap-2 rounded-full px-2">
                <Checkbox
                  checked={f.weekend.includes(d)}
                  onChange={(e) =>
                    setF({ ...f, weekend: e.target.checked ? [...f.weekend, d] : f.weekend.filter((x) => x !== d) })
                  }
                />
                <span className="text-sm">{t(`days.${d}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="sm:col-span-3">
          <InlineError error={error} />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <Button type="submit" variant={s ? "primary" : "tonal"} loading={pending}>
            {s ? t("save") : t("addSchedule")}
          </Button>
          {s && s.employees === 0 ? (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => void remove()}>
              <Trash2 aria-hidden />
              {t("deleteSchedule")}
            </Button>
          ) : null}
          {s && s.employees > 0 ? <span className="text-xs text-ink-500">{t("inUse")}</span> : null}
        </div>
      </form>
      {confirmDialog}
    </Card>
  );
}
