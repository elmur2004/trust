"use client";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Popover } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import { addMonths, monthWeeks, parseDateEntry } from "@/lib/date-entry";
import { addDays, dmy, todayCairo } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input, NativeSelect } from "./input";

const intl = (locale: string) => (locale === "en" ? "en-GB" : "ar-EG-u-nu-latn");
const format = (locale: string, ymd: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(intl(locale), { ...o, timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));

interface DateInputProps {
  id?: string;
  /** Sends the date as "YYYY-MM-DD" with the form, like a native date field. */
  name?: string;
  value?: string;
  defaultValue?: string;
  /** "YYYY-MM-DD", or "" when the field is empty or left with something that is not a date. */
  onValueChange?: (ymd: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

/**
 * A date as the rest of the app writes it, dd/mm/yyyy, typed or picked. Use it instead of `<input type="date">`, which
 * follows the browser's language: on an English phone the same field reads month first.
 */
export function DateInput({
  id,
  name,
  value,
  defaultValue,
  onValueChange,
  min,
  max,
  required,
  disabled,
  autoFocus,
  className,
  "aria-label": label,
  "aria-describedby": describedBy,
}: DateInputProps) {
  const t = useTranslations("dateField");
  const [ymd, setYmd] = useState(value ?? defaultValue ?? "");
  const [text, setText] = useState(ymd ? dmy(ymd) : "");
  const [left, setLeft] = useState(false);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const problemId = useId();

  // the parent moved to another date (next day, another record)
  if (value !== seen) {
    setSeen(value);
    if (value !== undefined && value !== ymd) {
      setYmd(value);
      setText(value ? dmy(value) : "");
    }
  }

  const commit = (next: string) => {
    if (next === ymd) return;
    setYmd(next);
    onValueChange?.(next);
  };
  const typed = (v: string) => {
    setLeft(false);
    const next = parseDateEntry(v);
    // "20122026" and a pasted ISO date get their slashes; what is still being typed is left alone
    setText(next && !/^\d{1,2}\/\d{1,2}\//.test(v) ? dmy(next) : v);
    if (next) commit(next);
    else if (!v.trim()) commit("");
  };
  const leave = () => {
    setLeft(true);
    const next = parseDateEntry(text, true);
    if (next) {
      setText(dmy(next));
      commit(next);
    } else if (text.trim()) commit("");
    else if (required && value) {
      // the parent always has a date (a day filter): an emptied field goes back to it
      setText(dmy(value));
      setYmd(value);
    }
  };

  const now = parseDateEntry(text, left);
  const problem =
    text.trim() && !now
      ? t("invalid")
      : now && min && now < min
        ? t("tooEarly", { date: dmy(min) })
        : now && max && now > max
          ? t("tooLate", { date: dmy(max) })
          : "";
  useEffect(() => input.current?.setCustomValidity(problem), [problem]);

  const controlled = value !== undefined;
  useEffect(() => {
    const form = input.current?.form;
    if (controlled || !form) return;
    const back = () => {
      setYmd(defaultValue ?? "");
      setText(defaultValue ? dmy(defaultValue) : "");
      setLeft(false);
    };
    form.addEventListener("reset", back);
    return () => form.removeEventListener("reset", back);
  }, [controlled, defaultValue]);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className={className}>
        <Popover.Anchor asChild>
          <div className="relative">
            {/* ps/pe follow the input's own ltr; the rtl: variants follow the page, so the gap stays under the button */}
            <Input
              ref={input}
              id={id}
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              placeholder={t("placeholder")}
              value={text}
              required={required}
              disabled={disabled}
              autoFocus={autoFocus}
              aria-invalid={(left && !!problem) || undefined}
              aria-label={label}
              aria-describedby={[describedBy, left && problem ? problemId : ""].filter(Boolean).join(" ") || undefined}
              onChange={(e) => typed(e.target.value)}
              onBlur={leave}
              onKeyDown={(e) => e.key === "Enter" && leave()} // Enter sends the form without leaving the field
              className="ps-4 pe-12 tabular rtl:ps-12 rtl:pe-4"
            />
            {name ? <input type="hidden" name={name} value={ymd} disabled={disabled} /> : null}
            <Popover.Trigger asChild>
              <button
                type="button"
                disabled={disabled}
                aria-label={t("open")}
                className="absolute inset-y-0 end-0 grid w-11 place-items-center rounded-control text-ink-500 hover:text-ink-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500 disabled:pointer-events-none disabled:opacity-50"
              >
                <CalendarDays className="size-4" aria-hidden />
              </button>
            </Popover.Trigger>
          </div>
        </Popover.Anchor>
        {left && problem ? (
          <p id={problemId} role="alert" className="mt-1.5 text-sm text-danger-600">
            {problem}
          </p>
        ) : null}
      </div>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t("choose")}
          data-date-popover
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-cursor]")?.focus();
          }}
          className="z-[60] max-h-dvh w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-panel bg-surface p-3 shadow-pop ring-1 ring-ink-200 focus:outline-none"
        >
          <Calendar
            value={ymd}
            min={min}
            max={max}
            clearable={!required}
            onPick={(next) => {
              setText(next ? dmy(next) : "");
              commit(next);
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** One month, Saturday first. Arrows move by day and week, Page Up/Down by month (with Shift by year). */
function Calendar({
  value,
  min,
  max,
  clearable,
  onPick,
}: {
  value: string;
  min?: string;
  max?: string;
  clearable: boolean;
  onPick: (ymd: string) => void;
}) {
  const t = useTranslations("dateField");
  const tc = useTranslations("common");
  const locale = useLocale();
  const today = todayCairo();
  const inRange = (d: string) => (!min || d >= min) && (!max || d <= max);
  const [cursor, setCursor] = useState(value || (min && today < min ? min : max && today > max ? max : today));
  const grid = useRef<HTMLTableElement>(null);
  const follow = useRef(false);
  const captionId = useId();

  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    grid.current?.querySelector<HTMLElement>("[data-cursor]")?.focus();
  }, [cursor]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const ahead = locale === "en" ? 1 : -1; // the next day is on the left in Arabic
    const weekday = (new Date(`${cursor}T00:00:00Z`).getUTCDay() + 1) % 7;
    const to = {
      ArrowRight: () => addDays(cursor, ahead),
      ArrowLeft: () => addDays(cursor, -ahead),
      ArrowDown: () => addDays(cursor, 7),
      ArrowUp: () => addDays(cursor, -7),
      Home: () => addDays(cursor, -weekday),
      End: () => addDays(cursor, 6 - weekday),
      PageUp: () => addMonths(cursor, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(cursor, e.shiftKey ? 12 : 1),
    }[e.key];
    if (!to) return;
    e.preventDefault();
    follow.current = true;
    setCursor(to());
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-1">
        <Button
          size="icon"
          variant="ghost"
          aria-label={tc("prevMonth")}
          onClick={() => setCursor(addMonths(cursor, -1))}
        >
          <ChevronRight aria-hidden className="ltr:rotate-180" />
        </Button>
        <p id={captionId} aria-live="polite" className="text-sm font-medium text-ink-900 tabular">
          {format(locale, cursor, { month: "long", year: "numeric" })}
        </p>
        <Button
          size="icon"
          variant="ghost"
          aria-label={tc("nextMonth")}
          onClick={() => setCursor(addMonths(cursor, 1))}
        >
          <ChevronLeft aria-hidden className="ltr:rotate-180" />
        </Button>
      </div>
      <table
        ref={grid}
        role="grid"
        aria-labelledby={captionId}
        onKeyDown={onKeyDown}
        className="mt-1 w-full table-fixed"
      >
        <thead>
          <tr>
            {monthWeeks("2026-08")[0]!.map((d) => (
              <th key={d} scope="col" className="h-8 text-xs font-normal text-ink-500">
                <span aria-hidden>{format(locale, d!, { weekday: "narrow" })}</span>
                <span className="sr-only">{format(locale, d!, { weekday: "long" })}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(cursor.slice(0, 7)).map((week, i) => (
            <tr key={i}>
              {week.map((d, j) => (
                <td key={d ?? j} role="gridcell" aria-selected={d ? d === value : undefined} className="p-0.5">
                  {d ? (
                    <button
                      type="button"
                      tabIndex={d === cursor ? 0 : -1}
                      data-cursor={d === cursor || undefined}
                      aria-label={format(locale, d, {
                        weekday: "long",
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                      aria-current={d === today ? "date" : undefined}
                      aria-disabled={!inRange(d) || undefined}
                      onClick={() => inRange(d) && onPick(d)}
                      className={cn(
                        "h-9 w-full rounded-control text-sm text-ink-900 tabular hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 pointer-coarse:h-11",
                        d === today && "font-medium ring-1 ring-gold-400 ring-inset",
                        d === value && "bg-ink-950 text-cream hover:bg-ink-900",
                        !inRange(d) && "cursor-not-allowed text-ink-400 hover:bg-transparent",
                      )}
                    >
                      {Number(d.slice(8))}
                    </button>
                  ) : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex justify-between gap-2 empty:hidden">
        {inRange(today) ? (
          <Button size="sm" variant="ghost" onClick={() => onPick(today)}>
            {t("today")}
          </Button>
        ) : null}
        {clearable && value ? (
          <Button size="sm" variant="ghost" className="ms-auto" onClick={() => onPick("")}>
            {tc("clear")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A clock time as two lists, "10 ص" and the minutes, in the app's language (`<input type="time">` follows the browser).
 * The value is "HH:mm", 24 h; "" until an hour is chosen.
 */
export function TimeInput({
  id,
  label,
  value,
  onValueChange,
  required,
  disabled,
  className,
  "aria-describedby": describedBy,
}: {
  id?: string;
  /** What the time is for: names both lists for a screen reader. */
  label: string;
  value: string;
  onValueChange: (hhmm: string) => void;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  "aria-describedby"?: string;
}) {
  const t = useTranslations("dateField");
  const locale = useLocale();
  const [hour = "", minute = "00"] = value.split(":");
  const hourName = (h: number) =>
    new Intl.DateTimeFormat(intl(locale), { hour: "numeric", hour12: true, timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, 0, 1, h)),
    );
  return (
    <div className={cn("flex gap-2", className)}>
      <NativeSelect
        id={id}
        aria-label={`${label}: ${t("hour")}`}
        aria-describedby={describedBy}
        className="min-w-0 flex-3"
        value={hour}
        required={required}
        disabled={disabled}
        onChange={(e) => onValueChange(e.target.value ? `${e.target.value}:${minute}` : "")}
      >
        {hour && required ? null : <option value="">{t("hour")}</option>}
        {Array.from({ length: 24 }, (_, h) => (
          <option key={h} value={pad(h)}>
            {hourName(h)}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label={`${label}: ${t("minutes")}`}
        className="min-w-0 flex-2"
        value={minute}
        disabled={disabled || !hour}
        onChange={(e) => onValueChange(`${hour}:${e.target.value}`)}
      >
        {Array.from({ length: 60 }, (_, m) => (
          <option key={m} value={pad(m)}>
            {pad(m)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** Date and time of a visit or follow-up; sends "YYYY-MM-DDTHH:mm" (Cairo wall clock, see `cairoLocalToIso`). */
export function DateTimeInput({
  id,
  name,
  label,
  autoFocus,
}: {
  id: string;
  name: string;
  label: string;
  autoFocus?: boolean;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <DateInput id={id} required autoFocus={autoFocus} value={date} onValueChange={setDate} />
      <TimeInput label={label} required value={time} onValueChange={setTime} />
      <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ""} />
    </div>
  );
}
