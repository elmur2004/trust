"use client";
/** The structured settings fields: payment terms, a min–max range, a time window, a choice, notification defaults. */
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { TimeInput } from "@/components/ui/date-input";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { normalizeNumberInput } from "@/lib/digits";
import { sum } from "@/lib/money";
import { OPTIONAL_GROUPS } from "@/modules/notifications/events";

interface Common<V> {
  id: string;
  label: string;
  hint?: string;
  disabled: boolean;
  value: V;
  onChange: (v: V) => void;
}

function Group({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2 sm:col-span-2">
      <legend className="text-sm font-medium text-ink-900">{label}</legend>
      {hint ? <p className="text-xs text-ink-500">{hint}</p> : null}
      {children}
    </fieldset>
  );
}

type Term = { label: string; percent: string };

const totalOf = (terms: Term[]) => {
  const parts = terms.map((x) => normalizeNumberInput(x.percent)).filter((x) => /^\d+(\.\d+)?$/.test(x));
  return sum(parts);
};

export function TermsField({ id, label, hint, disabled, value, onChange }: Common<Term[]>) {
  const t = useTranslations("settings.terms");
  const total = totalOf(value);
  const set = (k: number, patch: Partial<Term>) => onChange(value.map((x, i) => (i === k ? { ...x, ...patch } : x)));
  return (
    <Group label={label} hint={hint}>
      {value.map((term, k) => (
        <div key={k} className="flex flex-wrap items-end gap-2">
          <Field id={`${id}-l${k}`} label={t("label", { n: k + 1 })} className="min-w-48 flex-1">
            <Input
              id={`${id}-l${k}`}
              required
              maxLength={120}
              disabled={disabled}
              value={term.label}
              onChange={(e) => set(k, { label: e.target.value })}
            />
          </Field>
          <Field id={`${id}-p${k}`} label={t("percent", { n: k + 1 })} className="w-28">
            <Input
              id={`${id}-p${k}`}
              required
              dir="ltr"
              inputMode="decimal"
              disabled={disabled}
              value={term.percent}
              onChange={(e) => set(k, { percent: e.target.value })}
            />
          </Field>
          {disabled ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("remove", { n: k + 1 })}
              disabled={value.length === 1}
              onClick={() => onChange(value.filter((_, i) => i !== k))}
            >
              <Trash2 aria-hidden />
            </Button>
          )}
        </div>
      ))}
      <p role="status" className={`text-sm ${total.eq(100) ? "text-success-600" : "text-warning-700"}`}>
        {t("total", { total: total.toString() })}
      </p>
      {disabled || value.length >= 12 ? null : (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onChange([...value, { label: "", percent: "" }])}
        >
          <Plus aria-hidden />
          {t("add")}
        </Button>
      )}
    </Group>
  );
}

export function RangeField({ id, label, hint, disabled, value, onChange }: Common<{ min: number; max: number }>) {
  const t = useTranslations("settings.range");
  return (
    <Group label={label} hint={hint}>
      <div className="phone-pair gap-2 sm:grid-cols-2">
        {(["min", "max"] as const).map((k) => (
          <Field key={k} id={`${id}-${k}`} label={t(k)}>
            <Input
              id={`${id}-${k}`}
              dir="ltr"
              inputMode="numeric"
              disabled={disabled}
              value={String(value[k])}
              onChange={(e) => onChange({ ...value, [k]: e.target.value as unknown as number })}
            />
          </Field>
        ))}
      </div>
    </Group>
  );
}

export function WindowField({ id, label, hint, disabled, value, onChange }: Common<{ from: string; to: string }>) {
  const t = useTranslations("settings.window");
  return (
    <Group label={label} hint={hint}>
      <div className="phone-pair gap-2 sm:grid-cols-2">
        {(["from", "to"] as const).map((k) => (
          <Field key={k} id={`${id}-${k}`} label={t(k)}>
            <TimeInput
              id={`${id}-${k}`}
              label={t(k)}
              required
              disabled={disabled}
              value={value[k]}
              onValueChange={(time) => onChange({ ...value, [k]: time })}
            />
          </Field>
        ))}
      </div>
    </Group>
  );
}

export function SelectField({
  id,
  label,
  hint,
  disabled,
  value,
  onChange,
  options,
  labels,
}: Common<string> & { options: readonly string[]; labels: string }) {
  const t = useTranslations();
  return (
    <Field id={id} label={label} hint={hint}>
      <NativeSelect id={id} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {t(`${labels}.${o}`)}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}

type Choices = Record<string, { inApp: boolean; push: boolean }>;

export function NotifyDefaultsField({ label, hint, disabled, value, onChange }: Common<Choices>) {
  const t = useTranslations("notifications");
  return (
    <Group label={label} hint={hint}>
      <table className="w-full text-sm">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="text-ink-500">
            <th className="py-2 text-start font-medium">{t("group")}</th>
            <th className="py-2 text-center font-medium">{t("inApp")}</th>
            <th className="py-2 text-center font-medium">{t("push")}</th>
          </tr>
        </thead>
        <tbody>
          {OPTIONAL_GROUPS.map((g) => {
            const choice = value[g] ?? { inApp: true, push: true };
            return (
              <tr key={g} className="border-t border-ink-100">
                <td className="py-2">{t(`groups.${g}`)}</td>
                {(["inApp", "push"] as const).map((k) => (
                  <td key={k} className="py-2 text-center">
                    <label className="inline-grid size-12 cursor-pointer place-items-center">
                      <Checkbox
                        aria-label={`${t(`groups.${g}`)} — ${t(k)}`}
                        disabled={disabled}
                        checked={choice[k]}
                        onChange={(e) => onChange({ ...value, [g]: { ...choice, [k]: e.target.checked } })}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Group>
  );
}
