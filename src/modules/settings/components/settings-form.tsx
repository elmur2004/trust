"use client";
/** A settings group as one form: fields from the group config; read-only for keys the user may not change. */
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { TimeInput } from "@/components/ui/date-input";
import { Field, Input, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { saveSettingsAction } from "../actions";
import type { FieldType } from "../groups";
import { NotifyDefaultsField, RangeField, SelectField, TermsField, WindowField } from "./setting-fields";

type Row = { key: string; type: FieldType; value: unknown; editable: boolean; money: boolean };
const keyOf = (k: string) => k.replaceAll(".", "_");

export function SettingsForm({ group, rows }: { group: string; rows: Row[] }) {
  const t = useTranslations("settings");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [v, setV] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(rows.map((r) => [r.key, r.type.kind === "lines" ? (r.value as string[]).join("\n") : r.value])),
  );
  const out = () =>
    Object.fromEntries(
      rows
        .filter((r) => r.editable)
        .map((r) => {
          const x = v[r.key];
          if (r.type.kind === "int") return [r.key, Number(normalizeNumberInput(String(x ?? "")) || "0")];
          if (r.type.kind === "decimal") return [r.key, normalizeNumberInput(String(x ?? ""))];
          if (r.type.kind === "range") {
            const range = x as { min: unknown; max: unknown };
            const n = (v: unknown) => Number(normalizeNumberInput(String(v ?? "")) || "0");
            return [r.key, { min: n(range.min), max: n(range.max) }];
          }
          if (r.type.kind === "terms")
            return [
              r.key,
              (x as { label: string; percent: string }[]).map((term) => ({
                label: term.label,
                percent: normalizeNumberInput(term.percent),
              })),
            ];
          if (r.type.kind === "lines")
            return [
              r.key,
              String(x ?? "")
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean),
            ];
          return [r.key, x];
        }),
    );
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveSettingsAction({ group, values: out() }),
          () => (toast.success(t("saved")), router.refresh()),
          {
            inline: true,
          },
        );
      }}
    >
      {rows.map((r) => {
        const id = `set-${keyOf(r.key)}`;
        const label = t(`keys.${keyOf(r.key)}`);
        const wide = r.type.kind === "textarea" || r.type.kind === "lines";
        // a field this user can't change says who can
        const who = r.editable ? undefined : t(r.money ? "readOnlyMoney" : "readOnlyManage");
        // what the field changes, then who may change it
        const help = t.has(`help.${keyOf(r.key)}`) ? t(`help.${keyOf(r.key)}`) : undefined;
        const hint = [help, who].filter(Boolean).join(" · ") || undefined;
        const common = { id, label, hint, disabled: !r.editable, onChange: (x: unknown) => setV({ ...v, [r.key]: x }) };
        if (r.type.kind === "terms")
          return <TermsField key={r.key} {...common} value={v[r.key] as { label: string; percent: string }[]} />;
        if (r.type.kind === "range")
          return <RangeField key={r.key} {...common} value={v[r.key] as { min: number; max: number }} />;
        if (r.type.kind === "window")
          return <WindowField key={r.key} {...common} value={v[r.key] as { from: string; to: string }} />;
        if (r.type.kind === "select")
          return (
            <SelectField
              key={r.key}
              {...common}
              value={String(v[r.key] ?? "")}
              options={r.type.options}
              labels={r.type.labels}
            />
          );
        if (r.type.kind === "notifyDefaults")
          return (
            <NotifyDefaultsField
              key={r.key}
              {...common}
              value={v[r.key] as Record<string, { inApp: boolean; push: boolean }>}
            />
          );
        if (r.type.kind === "bool")
          return (
            <label key={r.key} className="flex min-h-11 items-center gap-3 sm:col-span-2">
              <Checkbox
                checked={!!v[r.key]}
                disabled={!r.editable}
                onChange={(e) => setV({ ...v, [r.key]: e.target.checked })}
              />
              <span>
                {label}
                {hint ? <span className="block text-xs text-ink-500">{hint}</span> : null}
              </span>
            </label>
          );
        return (
          <Field key={r.key} id={id} label={label} hint={hint} className={wide ? "sm:col-span-2" : ""}>
            {wide ? (
              <Textarea
                id={id}
                rows={r.type.kind === "lines" ? 4 : 3}
                disabled={!r.editable}
                value={String(v[r.key] ?? "")}
                onChange={(e) => setV({ ...v, [r.key]: e.target.value })}
              />
            ) : r.type.kind === "time" ? (
              <TimeInput
                id={id}
                label={label}
                required
                disabled={!r.editable}
                value={String(v[r.key] ?? "")}
                onValueChange={(time) => setV({ ...v, [r.key]: time })}
              />
            ) : (
              <Input
                id={id}
                dir={r.type.kind === "text" ? undefined : "ltr"}
                inputMode={r.type.kind === "int" ? "numeric" : r.type.kind === "decimal" ? "decimal" : undefined}
                disabled={!r.editable}
                value={String(v[r.key] ?? "")}
                onChange={(e) => setV({ ...v, [r.key]: e.target.value })}
              />
            )}
          </Field>
        );
      })}
      <div className="sm:col-span-2">
        <InlineError error={error} />
      </div>
      {rows.some((r) => r.editable) ? (
        <div className="sm:col-span-2">
          <Button type="submit" loading={pending}>
            {t("save")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
