"use client";
/**
 * كشوف الحصر: lists of measured walls, boards, lights, doors … each with its total, for whatever the rooms don't give.
 * One is open at a time; the others show their total and the lines that take it.
 */
import { ChevronDown, Minus, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { memo, useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { MAX_SHEETS } from "../../schema";
import { sizesOf } from "../../takeoff";
import {
  isBlankRow,
  newRow,
  newSheet,
  pasteRows,
  rowTotal,
  sheetTotal,
  sizeValue,
  unlinked,
  type Form,
  type RowForm,
  type SheetForm,
} from "../takeoff-model";
import { CELL, CELLS, NumberCell } from "./cells";

const key = () => crypto.randomUUID();
const rowId = (row: string, field: string) => `row-${row}-${field}`;
const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

export function SheetsCard({
  sheets,
  units,
  usedBy,
  open,
  onOpen,
  editable,
  change,
}: {
  sheets: SheetForm[];
  units: { code: string; nameAr: string }[];
  /** The lines that take each sheet's total, by its key. */
  usedBy: Map<string, string[]>;
  open: string | null;
  onOpen: (key: string | null) => void;
  editable: boolean;
  change: (f: (x: Form) => Form) => void;
}) {
  const t = useTranslations("estimates.takeoff.sheets");
  const tc = useTranslations("common");
  const setSheet = useCallback(
    (k: string, f: (s: SheetForm) => SheetForm) =>
      change((x) => ({ ...x, sheets: x.sheets.map((s) => (s.key === k ? f(s) : s)) })),
    [change],
  );
  const add = () => {
    const s = newSheet(key());
    change((x) => ({ ...x, sheets: [...x.sheets, s] }));
    onOpen(s.key);
    focus(`sheet-${s.key}-name`);
  };
  const remove = (s: SheetForm, i: number) => {
    const lines = usedBy.get(s.key)?.length ?? 0;
    const kept: { rules: Form["rules"] } = { rules: {} };
    change((x) => {
      kept.rules = x.rules;
      return { ...x, sheets: x.sheets.filter((y) => y.key !== s.key), rules: unlinked(x.rules, s.key) };
    });
    focus("add-sheet");
    toast.success(t("removed", { name: s.nameAr.trim() || t("untitled"), lines }), {
      duration: 10_000,
      action: {
        label: tc("undo"),
        onClick: () =>
          change((x) => ({
            ...x,
            sheets: [...x.sheets.slice(0, i), s, ...x.sheets.slice(i)],
            // only the ties that went with it: what was changed since stays
            rules: Object.fromEntries(
              Object.entries(x.rules).map(([id, r]) => {
                const old = kept.rules[id];
                return [id, old?.sheet === s.key && !r.measure ? old : r];
              }),
            ),
          })),
      },
    });
  };
  const unitName = (code: string) => units.find((u) => u.code === code)?.nameAr ?? code;
  return (
    <Card className="space-y-4" role="region" aria-labelledby="sheets-title">
      <div className="max-w-prose">
        <h2 id="sheets-title" className="font-display text-lg text-ink-900">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-ink-500">{t("hint")}</p>
      </div>
      {sheets.length ? (
        <ul className="divide-y divide-ink-200 overflow-clip rounded-panel border border-ink-200">
          {sheets.map((s, i) => {
            const isOpen = open === s.key;
            const lines = usedBy.get(s.key) ?? [];
            const filled = s.rows.filter((r) => !isBlankRow(r, s.unitCode)).length;
            return (
              <li key={s.key} data-testid="sheet" className={cn(isOpen && "bg-surface-2")}>
                <h3>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`sheet-${s.key}`}
                    onClick={() => onOpen(isOpen ? null : s.key)}
                    className="flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-start hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500"
                  >
                    <ChevronDown
                      aria-hidden
                      className={cn("size-4 shrink-0 text-ink-500 transition-transform", isOpen && "rotate-180")}
                    />
                    <span className="min-w-0 flex-1 basis-32">
                      <span className="block text-sm font-medium text-ink-900">{s.nameAr.trim() || t("untitled")}</span>
                      <span className="mt-0.5 block truncate text-xs text-ink-500">
                        {lines.length ? t("usedBy", { n: lines.length, line: lines[0]! }) : t("rows", { n: filled })}
                      </span>
                    </span>
                    {filled && !lines.length ? <StatusChip tone="warning">{t("unused")}</StatusChip> : null}
                    <span className="text-sm font-medium text-ink-900" data-testid="sheet-total">
                      <QtyText value={sheetTotal(s)} unit={unitName(s.unitCode)} />
                    </span>
                  </button>
                </h3>
                {isOpen ? (
                  <div id={`sheet-${s.key}`} className="space-y-4 border-t border-ink-200 bg-surface p-4">
                    <SheetBody sheet={s} units={units} editable={editable} setSheet={setSheet} />
                    {editable ? (
                      <div className="flex justify-end border-t border-ink-200 pt-3">
                        <Button type="button" variant="ghost" size="sm" onClick={() => remove(s, i)}>
                          <Trash2 aria-hidden />
                          {t("remove")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {editable ? (
        <Button id="add-sheet" variant="secondary" disabled={sheets.length >= MAX_SHEETS} onClick={add}>
          <Plus aria-hidden />
          {t("add")}
        </Button>
      ) : null}
    </Card>
  );
}

/** Where, what, taken away or added, how many, the sizes, what it comes to. */
const GRID: Record<number, string> = {
  0: "lg:grid-cols-[9rem_minmax(10rem,1fr)_2.75rem_5.5rem_5.5rem_2.75rem]",
  1: "lg:grid-cols-[9rem_minmax(10rem,1fr)_2.75rem_5rem_5.5rem_5.5rem_2.75rem]",
  2: "lg:grid-cols-[9rem_minmax(9rem,1fr)_2.75rem_5rem_5.5rem_5.5rem_5.5rem_2.75rem]",
  3: "lg:grid-cols-[8rem_minmax(8rem,1fr)_2.75rem_4.5rem_5rem_5rem_5rem_5.5rem_2.75rem]",
};

function SheetBody({
  sheet: s,
  units,
  editable,
  setSheet,
}: {
  sheet: SheetForm;
  units: { code: string; nameAr: string }[];
  editable: boolean;
  setSheet: (key: string, f: (s: SheetForm) => SheetForm) => void;
}) {
  const t = useTranslations("estimates.takeoff.sheets");
  const tt = useTranslations("estimates.takeoff");
  const sizes = sizesOf(s.unitCode);
  // a wall is a length and a height, a floor a length and a width: the sheet can't know which it lists
  const labels = useMemo(
    () => sizes.map((f) => (f === "width" && s.unitCode === "m2" ? t("widthOrHeight") : tt(f))),
    [sizes, s.unitCode, t, tt],
  );
  const setRow = useCallback(
    (k: string, patch: Partial<RowForm>) =>
      setSheet(s.key, (x) => ({ ...x, rows: x.rows.map((r) => (r.key === k ? { ...r, ...patch } : r)) })),
    [setSheet, s.key],
  );
  const removeRow = useCallback(
    (k: string) => {
      // the keyboard goes on from the row that takes its place
      const words = document.getElementById(rowId(k, "label"));
      const li = words?.closest("li");
      const near = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector("input[id$='-label']");
      setSheet(s.key, (x) => ({ ...x, rows: x.rows.filter((r) => r.key !== k) }));
      focus(near?.id ?? `sheet-${s.key}-add`);
    },
    [setSheet, s.key],
  );
  const addRow = useCallback(() => {
    const k = key();
    setSheet(s.key, (x) => ({ ...x, rows: [...x.rows, newRow(k, x.rows.at(-1))] }));
    focus(rowId(k, "label"));
  }, [setSheet, s.key]);
  const paste = useCallback(
    (k: string, text: string) => {
      // read on its own first: the updater below may run twice
      const read = pasteRows(newSheet("", s.unitCode), 0, text, key);
      if (!read) return false;
      setSheet(
        s.key,
        (x) =>
          pasteRows(
            x,
            Math.max(
              0,
              x.rows.findIndex((r) => r.key === k),
            ),
            text,
            key,
          )?.sheet ?? x,
      );
      toast.success(t("pasted", { n: read.added }));
      return true;
    },
    [setSheet, s.key, s.unitCode, t],
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <Field id={`sheet-${s.key}-name`} label={t("name")}>
          <Input
            id={`sheet-${s.key}-name`}
            value={s.nameAr}
            maxLength={120}
            disabled={!editable}
            placeholder={t("namePlaceholder")}
            onChange={(e) => setSheet(s.key, (x) => ({ ...x, nameAr: e.target.value }))}
          />
        </Field>
        <Field id={`sheet-${s.key}-unit`} label={t("unit")}>
          <NativeSelect
            id={`sheet-${s.key}-unit`}
            value={s.unitCode}
            disabled={!editable}
            onChange={(e) => setSheet(s.key, (x) => ({ ...x, unitCode: e.target.value }))}
          >
            {units.map((u) => (
              <option key={u.code} value={u.code}>
                {u.nameAr}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      {editable ? <p className="text-xs text-ink-500">{t("rowsHint")}</p> : null}
      <div className="space-y-3 lg:space-y-1.5">
        <div aria-hidden className={cn("hidden gap-2 text-xs font-medium text-ink-500 lg:grid", GRID[sizes.length])}>
          <span>{t("place")}</span>
          <span>{t("label")}</span>
          <span className="text-center">±</span>
          <span className="text-end">{tt("count")}</span>
          {labels.map((l) => (
            <span key={l} className="text-end">
              {l}
            </span>
          ))}
          <span className="text-end">{t("total")}</span>
          <span />
        </div>
        <ul className="space-y-3 lg:space-y-1.5">
          {s.rows.map((r, i) => (
            <SheetRow
              key={r.key}
              row={r}
              n={i + 1}
              last={i === s.rows.length - 1}
              unitCode={s.unitCode}
              labels={labels}
              editable={editable}
              setRow={setRow}
              removeRow={removeRow}
              addRow={addRow}
              paste={paste}
            />
          ))}
        </ul>
      </div>
      {editable ? (
        <Button id={`sheet-${s.key}-add`} type="button" variant="ghost" size="sm" onClick={addRow}>
          <Plus aria-hidden />
          {t("addRow")}
        </Button>
      ) : null}
    </>
  );
}

const SheetRow = memo(function SheetRow({
  row: r,
  n,
  last,
  unitCode,
  labels,
  editable,
  setRow,
  removeRow,
  addRow,
  paste,
}: {
  row: RowForm;
  n: number;
  last: boolean;
  unitCode: string;
  labels: string[];
  editable: boolean;
  setRow: (key: string, patch: Partial<RowForm>) => void;
  removeRow: (key: string) => void;
  addRow: () => void;
  paste: (key: string, text: string) => boolean;
}) {
  const t = useTranslations("estimates.takeoff.sheets");
  const tt = useTranslations("estimates.takeoff");
  const sizes = sizesOf(unitCode);
  const total = rowTotal(r, unitCode);
  // ten walls of one room are called the same: the number tells them apart
  const of = [r.label.trim() || r.place.trim(), t("rowN", { n })].filter(Boolean).join(" · ");
  const onEnter = last ? addRow : undefined;
  const number = (f: "count" | (typeof sizes)[number], label: string) => (
    <div key={f} className="lg:order-1">
      <span aria-hidden className="mb-1 block text-xs text-ink-500 lg:hidden">
        {label}
      </span>
      <NumberCell
        id={rowId(r.key, f)}
        label={`${label} — ${of}`}
        value={r[f]}
        valid={sizeValue(r[f]) !== null}
        disabled={!editable}
        onChange={(v) => setRow(r.key, { [f]: v })}
        onEnter={onEnter}
      />
    </div>
  );
  return (
    <li
      data-testid="sheet-row"
      className={cn(
        "gap-2 max-lg:space-y-2 max-lg:rounded-control max-lg:border max-lg:border-ink-200 max-lg:p-3 lg:grid lg:items-end",
        GRID[sizes.length],
        r.deduct && "[&_input]:text-danger-600",
      )}
    >
      <div className="flex flex-wrap gap-2 lg:contents">
        {(["place", "label"] as const).map((f) => (
          <div key={f} className={f === "place" ? "flex-[2_1_6rem]" : "flex-[3_1_8.5rem]"}>
            <span aria-hidden className="mb-1 block text-xs text-ink-500 lg:hidden">
              {t(f)}
            </span>
            <Input
              id={rowId(r.key, f)}
              aria-label={`${t(f)} — ${of}`}
              className={cn(CELL, "px-3")}
              value={r[f]}
              maxLength={f === "place" ? 120 : 300}
              disabled={!editable}
              onChange={(e) => setRow(r.key, { [f]: e.target.value })}
              onPaste={(e) => {
                if (paste(r.key, e.clipboardData.getData("text"))) e.preventDefault();
              }}
            />
          </div>
        ))}
      </div>
      {/* on a wide screen the sign stands before the numbers; Tab goes from the words straight to them */}
      <div className={cn(CELLS, "lg:contents")}>
        {number("count", tt("count"))}
        {sizes.map((f, i) => number(f, labels[i]!))}
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:contents">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={r.deduct}
          aria-label={`${t("deduct")} — ${of}`}
          title={t(r.deduct ? "deducted" : "added")}
          disabled={!editable}
          className={cn(
            "max-lg:border max-lg:border-ink-200 lg:w-full",
            r.deduct && "bg-danger-50 text-danger-600 hover:bg-danger-50",
          )}
          onClick={() => setRow(r.key, { deduct: !r.deduct })}
        >
          {r.deduct ? <Minus aria-hidden /> : <Plus aria-hidden />}
        </Button>
        <p className="flex min-h-10 min-w-fit flex-1 items-center gap-2 text-sm font-medium lg:order-1 lg:min-w-0 lg:justify-end pointer-coarse:min-h-11">
          <span aria-hidden className="text-xs font-normal text-ink-500 lg:hidden">
            {t("total")}
          </span>
          {total ? <QtyText value={total} /> : <span className="font-normal text-ink-500">—</span>}
        </p>
        {editable ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="lg:order-1"
            aria-label={`${t("removeRow")} — ${of}`}
            onClick={() => removeRow(r.key)}
          >
            <Trash2 aria-hidden />
          </Button>
        ) : null}
      </div>
    </li>
  );
});
