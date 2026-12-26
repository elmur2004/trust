"use client";
import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { SearchBox, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import {
  saveCategoryAction,
  saveContractorAction,
  saveRegionAction,
  saveSupplierAction,
  saveUnitAction,
  setActiveAction,
} from "../actions";

const SAVE = {
  unit: saveUnitAction,
  region: saveRegionAction,
  supplier: saveSupplierAction,
  contractor: saveContractorAction,
  category: saveCategoryAction,
} as const;
export type CrudKind = keyof typeof SAVE;

export type FieldDef =
  | { name: string; label: string; type: "text" | "textarea"; required?: boolean; hint?: string; ltr?: boolean }
  | { name: string; label: string; type: "int"; min?: number; max?: number; hint?: string }
  | { name: string; label: string; type: "select"; options: { value: string; label: string }[]; emptyLabel?: string }
  | { name: string; label: string; type: "multi"; options: { value: string; label: string }[] }
  | { name: string; label: string; type: "tags"; hint?: string };

export type FormValue = string | number | null | string[];

export interface CrudRow {
  id: string;
  active: boolean;
  cells: React.ReactNode[];
  /** The row's name in plain text, for the buttons' labels. */
  name: string;
  form: Record<string, FormValue>;
  indent?: boolean;
}

/**
 * Config-driven list + side-sheet form for the simple catalog entities (design system §6: DataTable + Sheet).
 * Server pages pass plain data; the save action is chosen by `kind`.
 */
export function CrudScreen({
  kind,
  labels,
  columns,
  rows,
  fields,
  canEdit,
  searchPlaceholder,
  defaults = {},
}: {
  kind: CrudKind;
  labels: { title: string; new: string; empty: string; saved: string; editTitle?: string };
  columns: { label: string; numeric?: boolean; ltr?: boolean }[];
  rows: CrudRow[];
  fields: FieldDef[];
  canEdit: boolean;
  searchPlaceholder?: string;
  defaults?: Record<string, FormValue>;
}) {
  const t = useTranslations("common");
  const [editing, setEditing] = useState<{ id?: string; form: Record<string, FormValue> } | null>(null);
  const { run, pending, error, setError } = useActionRunner();

  const open = (e: { id?: string; form: Record<string, FormValue> }) => {
    setError(null);
    setEditing(e);
  };

  const submit = (form: Record<string, FormValue>) => {
    const payload: Record<string, unknown> = { ...form };
    if (editing?.id) payload.id = editing.id;
    for (const f of fields) {
      if (f.type === "int")
        payload[f.name] = form[f.name] === "" || form[f.name] === null ? null : Number(form[f.name]);
      if (f.type === "select" && form[f.name] === "") payload[f.name] = null;
    }
    run(
      () => (SAVE[kind] as (i: unknown) => ReturnType<(typeof SAVE)["unit"]>)(payload),
      () => {
        toast.success(labels.saved);
        setEditing(null);
      },
      { inline: true },
    );
  };

  return (
    <>
      <FilterBar
        search={searchPlaceholder ? <SearchBox placeholder={searchPlaceholder} /> : undefined}
        action={
          canEdit ? (
            <Button onClick={() => open({ form: { ...defaults } })}>
              <Plus aria-hidden />
              {labels.new}
            </Button>
          ) : null
        }
      />
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <ListEmpty ignore={["tab"]}>
            <EmptyState title={labels.empty} />
          </ListEmpty>
        ) : (
          <Table stack caption={labels.title}>
            <THead>
              <tr>
                {columns.map((c) => (
                  <Th key={c.label} numeric={c.numeric}>
                    {c.label}
                  </Th>
                ))}
                <Th>
                  <span className="sr-only">{t("actions")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.id} className={r.active ? undefined : "opacity-60"} data-testid={`row-${r.id}`}>
                  {r.cells.map((c, i) => (
                    <Td
                      key={i}
                      numeric={columns[i]?.numeric}
                      lead={i === 0}
                      label={i === 0 ? undefined : columns[i]?.label}
                      className={cn(i === 0 && "text-ink-900 max-sm:pe-20!", i === 0 && r.indent && "ps-10")}
                    >
                      {c === null || c === undefined || c === "" ? (
                        <span className="text-ink-500">—</span>
                      ) : columns[i]?.ltr ? (
                        <bdi dir="ltr">{c}</bdi>
                      ) : (
                        c
                      )}
                      {i === 0 && !r.active ? (
                        <StatusChip tone="neutral" className="ms-2">
                          {t("archived")}
                        </StatusChip>
                      ) : null}
                    </Td>
                  ))}
                  <Td corner className="text-end whitespace-nowrap">
                    {canEdit ? (
                      <>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${t("edit")} — ${r.name}`}
                          onClick={() => open({ id: r.id, form: r.form })}
                        >
                          <Pencil aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${r.active ? t("archive") : t("restore")} — ${r.name}`}
                          disabled={pending}
                          onClick={() =>
                            run(
                              () => setActiveAction({ kind, id: r.id, active: !r.active }),
                              () => toast.success(labels.saved),
                            )
                          }
                        >
                          {r.active ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
                        </Button>
                      </>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Sheet open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        {editing ? (
          <EntityForm
            title={editing.id ? (labels.editTitle ?? t("edit")) : labels.new}
            fields={fields}
            initial={editing.form}
            pending={pending}
            error={error}
            onSubmit={submit}
          />
        ) : null}
      </Sheet>
    </>
  );
}

function EntityForm({
  title,
  fields,
  initial,
  pending,
  error,
  onSubmit,
}: {
  title: string;
  fields: FieldDef[];
  initial: Record<string, FormValue>;
  pending: boolean;
  error: string | null;
  onSubmit: (v: Record<string, FormValue>) => void;
}) {
  const t = useTranslations("common");
  const [v, setV] = useState<Record<string, FormValue>>(initial);
  const set = (k: string, x: FormValue) => setV((s) => ({ ...s, [k]: x }));
  return (
    <SheetContent closeLabel={t("close")}>
      <form
        className="flex h-full flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(v);
        }}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {fields.map((f) => {
            const id = `f-${f.name}`;
            const val = v[f.name];
            switch (f.type) {
              case "text":
                return (
                  <Field key={f.name} id={id} label={f.label} hint={f.hint}>
                    <Input
                      id={id}
                      value={(val as string) ?? ""}
                      required={f.required}
                      dir={f.ltr ? "ltr" : undefined}
                      className={f.ltr ? "text-start" : undefined}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                  </Field>
                );
              case "textarea":
                return (
                  <Field key={f.name} id={id} label={f.label} hint={f.hint}>
                    <Textarea id={id} value={(val as string) ?? ""} onChange={(e) => set(f.name, e.target.value)} />
                  </Field>
                );
              case "int":
                return (
                  <Field key={f.name} id={id} label={f.label} hint={f.hint}>
                    <Input
                      id={id}
                      type="number"
                      inputMode="numeric"
                      min={f.min}
                      max={f.max}
                      value={val === null || val === undefined ? "" : String(val)}
                      onChange={(e) => set(f.name, e.target.value)}
                      className="tabular"
                    />
                  </Field>
                );
              case "select":
                return (
                  <Field key={f.name} id={id} label={f.label}>
                    <NativeSelect id={id} value={(val as string) ?? ""} onChange={(e) => set(f.name, e.target.value)}>
                      {f.emptyLabel ? <option value="">{f.emptyLabel}</option> : null}
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                );
              case "multi": {
                const sel = new Set((val as string[]) ?? []);
                return (
                  <fieldset key={f.name} className="space-y-2">
                    <legend className="text-sm font-medium text-ink-900">{f.label}</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {f.options.map((o) => (
                        <label key={o.value} className="flex items-center gap-2 text-sm text-ink-700">
                          <Checkbox
                            checked={sel.has(o.value)}
                            onChange={(e) => {
                              const n = new Set(sel);
                              if (e.target.checked) n.add(o.value);
                              else n.delete(o.value);
                              set(f.name, [...n]);
                            }}
                          />
                          {o.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              }
              case "tags":
                return (
                  <Field key={f.name} id={id} label={f.label} hint={f.hint}>
                    <Input
                      id={id}
                      defaultValue={((val as string[]) ?? []).join("، ")}
                      onChange={(e) =>
                        set(
                          f.name,
                          e.target.value
                            .split(/[,،]/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                        )
                      }
                    />
                  </Field>
                );
            }
          })}
          <InlineError error={error} />
        </SheetBody>
        <SheetFooter>
          <Button type="submit" loading={pending}>
            {t("save")}
          </Button>
        </SheetFooter>
      </form>
    </SheetContent>
  );
}
