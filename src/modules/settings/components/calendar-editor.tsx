"use client";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { addHolidayAction, removeHolidayAction, saveScheduleAction } from "../actions";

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
  const tc = useTranslations("common");
  const [d, setD] = useState("");
  const [n, setN] = useState("");
  const [removing, setRemoving] = useState<Holiday | null>(null);
  const dmy = (x: string) => x.split("-").reverse().join("/");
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
          <Field id="hol-date" label={t("date")} className="w-44">
            <Input id="hol-date" type="date" dir="ltr" required value={d} onChange={(e) => setD(e.target.value)} />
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
          <Button type="submit" loading={pending} className="min-h-11">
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
                onClick={() => setRemoving(h)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        <Dialog open={!!removing} onOpenChange={(o) => (o ? null : setRemoving(null))}>
          <DialogContent closeLabel={tc("close")}>
            <DialogTitle>{t("removeTitle")}</DialogTitle>
            <DialogDescription>
              {removing ? t("removeBody", { name: removing.name, date: dmy(removing.date) }) : null}
            </DialogDescription>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <DialogClose asChild>
                <Button variant="secondary" className="min-h-11">
                  {tc("cancel")}
                </Button>
              </DialogClose>
              <Button
                variant="danger"
                className="min-h-11"
                loading={pending}
                onClick={() =>
                  removing &&
                  run(
                    () => removeHolidayAction({ holidayId: removing.id }),
                    () => (setRemoving(null), toast.success(t("removed")), router.refresh()),
                  )
                }
              >
                {t("remove")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </Card>
      <div className="space-y-4">
        {schedules.map((s) => (
          <ScheduleCard key={s.id} s={s} />
        ))}
      </div>
    </div>
  );
}

const DAYS = [6, 0, 1, 2, 3, 4, 5]; // Saturday first, as in Egypt

function ScheduleCard({ s }: { s: Schedule }) {
  const t = useTranslations("settings.calendar");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState({
    startTime: s.startTime,
    endTime: s.endTime,
    grace: String(s.graceMinutes),
    weekend: s.weekendDays,
  });
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg text-ink-900">
        {s.name} <span className="text-sm text-ink-500">· {t("employees", { n: s.employees })}</span>
      </h2>
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () =>
              saveScheduleAction({
                scheduleId: s.id,
                startTime: f.startTime,
                endTime: f.endTime,
                graceMinutes: Number(normalizeNumberInput(f.grace) || "0"),
                weekendDays: f.weekend,
              }),
            () => (toast.success(t("saved")), router.refresh()),
            { inline: true },
          );
        }}
      >
        <Field id={`st-${s.id}`} label={t("start")}>
          <Input
            id={`st-${s.id}`}
            type="time"
            dir="ltr"
            value={f.startTime}
            onChange={(e) => setF({ ...f, startTime: e.target.value })}
          />
        </Field>
        <Field id={`en-${s.id}`} label={t("end")}>
          <Input
            id={`en-${s.id}`}
            type="time"
            dir="ltr"
            value={f.endTime}
            onChange={(e) => setF({ ...f, endTime: e.target.value })}
          />
        </Field>
        <Field id={`gr-${s.id}`} label={t("grace")}>
          <Input
            id={`gr-${s.id}`}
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
        <div className="sm:col-span-3">
          <Button type="submit" loading={pending}>
            {t("save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
