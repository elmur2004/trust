"use client";
/** A workbook read as an estimate: its lines to be checked, and what to save them as. Nothing is written before that. */
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Fragment, useState, useTransition } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { ComboOption } from "@/components/ui/combobox";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { normalizeArabic } from "@/lib/arabic";
import { normalizeNumberInput } from "@/lib/digits";
import { lineTotal, sum } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ImportedLine } from "../import/parse";
import { suggestRules } from "../suggest";
import { ClientPicker } from "./client-picker";
import { handOver, useWorkbook, type EstimatePreview, type HandedOver } from "./takeoff/import";

interface Created {
  estimateId: string;
  versionId: string;
  versionNo: number;
  lines: number;
}
export type ImportTarget = "TEMPLATE" | "ESTIMATE";

const SHOWN = 200;

/** Rows that say again what a line of their section said: an office copies a row and forgets it. */
function repeatedRows(lines: ImportedLine[]) {
  const seen = new Set<string>();
  return new Set(
    lines.flatMap((l) => {
      const key = [l.section, normalizeArabic(l.description), l.unitText, l.qty, l.rate].join("|");
      if (l.rate && seen.has(key)) return [l.row];
      seen.add(key);
      return [];
    }),
  );
}

export function ImportEstimate({
  file,
  estimate: res,
  takeoff,
  regions,
  canCreateClient,
  initialTarget,
  reading,
  onSheet,
}: {
  file: File;
  estimate: EstimatePreview;
  /** The same file has a take-off too: the new estimate can take it. */
  takeoff: HandedOver | null;
  regions: { id: string; nameAr: string }[];
  canCreateClient: boolean;
  initialTarget: ImportTarget;
  reading: boolean;
  onSheet: (name: string) => void;
}) {
  const t = useTranslations("estimates");
  const ti = useTranslations("estimates.import");
  const router = useRouter();
  const send = useWorkbook();
  const [unitMap, setUnitMap] = useState<Record<string, string>>({});
  const [target, setTarget] = useState<ImportTarget>(initialTarget);
  const [title, setTitle] = useState(() =>
    file.name
      .replace(/\.[^.]+$/, "")
      .replace(/[_]+/g, " ")
      .trim()
      .slice(0, 200),
  );
  const [regionId, setRegionId] = useState(regions[0]?.id ?? "");
  const [area, setArea] = useState("");
  const [client, setClient] = useState<ComboOption | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [toCatalog, setToCatalog] = useState(res.canAddToCatalog);
  const [notesToClient, setNotesToClient] = useState(false);
  const [withTakeoff, setWithTakeoff] = useState(true);
  /** Rows the person took out. */
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, startCreate] = useTransition();
  const [seen, setSeen] = useState(res);
  if (seen !== res) {
    // another tab of the file: its units are its own
    setSeen(res);
    setUnitMap({});
    setLeft(new Set());
    setReviewing(false);
  }
  const pending = reading || creating;

  const create = () =>
    startCreate(async () => {
      setError(null);
      const r = await send<Created>(file, {
        commit: "1",
        sheet: res.sheet,
        units: JSON.stringify(unitMap),
        leave: JSON.stringify([...left]),
        target,
        title,
        regionId,
        clientId: target === "ESTIMATE" ? (client?.id ?? "") : "",
        areaM2: target === "ESTIMATE" ? normalizeNumberInput(area) : "",
        addToCatalog: toCatalog ? "1" : "0",
        notesToClient: notesToClient ? "1" : "0",
      });
      if ("error" in r) return setError(r.error);
      const { data } = r;
      toast.success(ti("done", { n: data.lines }));
      if (takeoff && withTakeoff && !handOver(data.versionId, takeoff)) toast.warning(t("new.fileNotKept"));
      // the rooms come next: from then on the quantities compute themselves
      router.push(`/estimates/${data.estimateId}/v/${data.versionNo}/takeoff`);
    });

  const codeOf = (l: ImportedLine) => l.unitCode ?? unitMap[l.unitText] ?? "";
  const unitName = (l: ImportedLine) => res.units.find((u) => u.code === codeOf(l))?.nameAr ?? null;
  const { lines } = res;
  const kept = lines.filter((l) => !left.has(l.row));
  const known = lines.filter((l) => l.known).length;
  // what each line that comes in will be measured from: one that stays behind says nothing about the others
  const guesses = suggestRules(kept.map((l) => ({ ...l, id: String(l.row), unitCode: codeOf(l) })));
  const keptSum = sum(kept.map((l) => lineTotal(l.qty, l.rate ?? "0")));
  const mismatched = lines.filter((l) => l.sheetTotal).length;
  const repeated = repeatedRows(lines);
  const unseen = lines.filter((l) => l.hidden).length;
  const doubtful = lines.filter((l) => l.hidden || l.sheetTotal || !l.rate || repeated.has(l.row));
  const shown = reviewing ? doubtful : lines;
  const unresolved = res.unknownUnits.filter((u) => !unitMap[u] && kept.some((l) => !l.unitCode && l.unitText === u));
  const take = (row: number, on: boolean) => {
    const next = new Set(left);
    if (on) next.delete(row);
    else next.add(row);
    setLeft(next);
  };

  return (
    <>
      <Card className="space-y-4" aria-live="polite">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="font-display text-lg text-ink-900" data-testid="import-found">
              {ti("found", { n: lines.length, sections: new Set(lines.map((l) => l.section)).size })}
            </p>
            <p className="flex flex-wrap gap-1.5">
              {(
                [
                  ["success", "known", known],
                  ["info", "unknown", lines.length - known],
                  ["gold", "linked", guesses.size],
                  ["warning", "mismatch", mismatched],
                  ["warning", "repeated", repeated.size],
                  ["warning", "hidden", unseen],
                ] as const
              ).map(([tone, what, n]) =>
                n ? (
                  <StatusChip key={what} tone={tone} wrap>
                    {ti(what, { n })}
                  </StatusChip>
                ) : null,
              )}
            </p>
            <p className="text-sm text-ink-700" data-testid="import-sum">
              {ti("sum")}: <MoneyText value={keptSum} />
              {left.size ? <span className="text-ink-500"> · {ti("left", { n: left.size })}</span> : null}
            </p>
          </div>
          {res.sheets.length > 1 ? (
            <Field id="ie-sheet" label={ti("sheet")} className="w-64 max-sm:w-full">
              <NativeSelect
                id="ie-sheet"
                value={res.sheet}
                disabled={pending}
                onChange={(e) => onSheet(e.target.value)}
              >
                {res.sheets.map((s) => (
                  <option key={s.name} value={s.name}>
                    {ti("sheetOption", { name: s.name, n: s.lines })}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
        </div>
        {res.unknownUnits.length ? (
          <fieldset className="space-y-3 rounded-panel bg-warning-50 p-4">
            <legend className="float-start mb-2 w-full text-sm font-medium text-warning-700">
              {ti("unknownUnits")}
            </legend>
            <div className="clear-both grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {res.unknownUnits.map((u, i) => (
                <Field key={u} id={`ie-unit-${i}`} label={ti("unitFor", { unit: u || ti("emptyUnit") })}>
                  <NativeSelect
                    id={`ie-unit-${i}`}
                    value={unitMap[u] ?? ""}
                    onChange={(e) => setUnitMap({ ...unitMap, [u]: e.target.value })}
                  >
                    <option value="">{ti("pickUnit")}</option>
                    {res.units.map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.nameAr}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              ))}
            </div>
          </fieldset>
        ) : null}
        {res.skipped.length ? (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm text-ink-700">
              {ti("skipped", { n: res.skipped.length })}
            </summary>
            <ul className="space-y-1 text-sm text-ink-500">
              {res.skipped.map((s) => (
                <li key={s.row}>
                  <span className="tabular">{ti("row", { n: s.row })}</span> · {ti(`reasons.${s.reason}`)} ·{" "}
                  <span className="text-ink-700">{s.text}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <section aria-label={ti("preview")}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-6">
            <div>
              <h2 className="text-sm font-medium text-ink-900">{ti("preview")}</h2>
              <p id="ie-lines-hint" className="text-sm text-ink-500">
                {ti("previewHint")}
              </p>
            </div>
            {doubtful.length ? (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-900">
                <Checkbox checked={reviewing} onChange={(e) => setReviewing(e.target.checked)} />
                {ti("doubtful", { n: doubtful.length })}
              </label>
            ) : null}
          </div>
          <div
            className="max-h-[28rem] overflow-y-auto rounded-panel border border-ink-200 [--head-top:0px]"
            tabIndex={0}
            role="region"
            aria-label={ti("preview")}
            aria-describedby="ie-lines-hint"
          >
            <Table stack caption={ti("preview")}>
              <THead className="text-xs">
                <tr className="[&>th]:px-3 [&>th]:py-2">
                  <Th>{t("grid.item")}</Th>
                  <Th>{t("grid.unit")}</Th>
                  <Th numeric>{t("grid.qty")}</Th>
                  <Th numeric>{t("grid.unitPrice")}</Th>
                  <Th>{ti("takeoff")}</Th>
                </tr>
              </THead>
              <TBody>
                {shown.slice(0, SHOWN).map((l, i) => {
                  const guess = guesses.get(String(l.row));
                  const out = left.has(l.row);
                  const marks = [
                    l.hidden ? ti("hiddenLine") : "",
                    repeated.has(l.row) ? ti("repeatedLine") : "",
                  ].filter(Boolean);
                  return (
                    <Fragment key={l.row}>
                      {l.section !== shown[i - 1]?.section && l.section ? (
                        <Tr className="bg-surface-2">
                          <Td colSpan={5} lead className="py-2 text-sm font-medium text-ink-900">
                            {l.section}
                          </Td>
                        </Tr>
                      ) : null}
                      <Tr className={cn("[&>td]:px-3 [&>td]:py-2", out && "bg-surface-2 text-ink-500")}>
                        <Td lead>
                          <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
                            <Checkbox className="mt-1" checked={!out} onChange={(e) => take(l.row, e.target.checked)} />
                            <span>
                              <span className={out ? "line-through" : "text-ink-900"}>{l.description}</span>
                              {l.known ? null : <span className="ms-2 text-xs text-ink-500">{ti("newLine")}</span>}
                              {marks.map((m) => (
                                <span key={m} className="block text-xs text-warning-700">
                                  {m}
                                </span>
                              ))}
                            </span>
                          </label>
                        </Td>
                        <Td label={t("grid.unit")}>{unitName(l) ?? (l.unitText || "—")}</Td>
                        <Td numeric label={t("grid.qty")}>
                          <QtyText value={l.qty} />
                        </Td>
                        <Td numeric label={t("grid.unitPrice")}>
                          {l.rate ? (
                            <MoneyText value={l.rate} currency={false} />
                          ) : (
                            <span className="text-warning-700">{ti("noRate")}</span>
                          )}
                          {l.sheetTotal ? (
                            <span className="mt-0.5 block text-xs text-warning-700">
                              {t.rich("import.sheetTotal", {
                                total: () => <MoneyText value={l.sheetTotal!} currency={false} />,
                              })}
                            </span>
                          ) : null}
                        </Td>
                        <Td label={ti("takeoff")} className="text-ink-500" full>
                          {guess ? t(`takeoff.measures.${guess.measure}`) : "—"}
                        </Td>
                      </Tr>
                    </Fragment>
                  );
                })}
              </TBody>
            </Table>
          </div>
          {shown.length > SHOWN ? (
            <p className="mt-2 text-sm text-ink-500">{ti("moreLines", { n: shown.length - SHOWN })}</p>
          ) : null}
        </section>
      </Card>

      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink-900">{ti("saveAs")}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(["TEMPLATE", "ESTIMATE"] as const).map((x) => (
                <label
                  key={x}
                  className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control border border-ink-200 px-4 text-sm text-ink-900 has-checked:border-gold-500 has-checked:bg-gold-50"
                >
                  <input
                    type="radio"
                    name="target"
                    className="size-4 accent-ink-950"
                    checked={target === x}
                    onChange={() => setTarget(x)}
                  />
                  {ti(x === "TEMPLATE" ? "asTemplate" : "asEstimate")}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="ie-title"
              label={target === "TEMPLATE" ? t("templates.name") : t("new.titleField")}
              className="sm:col-span-2"
            >
              <Input
                id="ie-title"
                required
                minLength={2}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field id="ie-region" label={t("list.region")}>
              <NativeSelect id="ie-region" required value={regionId} onChange={(e) => setRegionId(e.target.value)}>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameAr}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {target === "ESTIMATE" ? (
              <Field id="ie-area" label={t("new.area")}>
                <Input
                  id="ie-area"
                  inputMode="decimal"
                  dir="ltr"
                  className="tabular"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                />
              </Field>
            ) : null}
          </div>
          {target === "ESTIMATE" ? (
            <ClientPicker
              id="ie-client"
              value={client}
              onChange={setClient}
              onBlocked={setBlocked}
              canCreate={canCreateClient}
              hint={t("new.clientHint")}
            />
          ) : null}
          {res.canAddToCatalog && kept.some((l) => !l.known) ? (
            <Option checked={toCatalog} onChange={setToCatalog} hint={ti("addToCatalogHint")}>
              {ti("addToCatalog")}
            </Option>
          ) : null}
          {takeoff ? (
            <Option checked={withTakeoff} onChange={setWithTakeoff} hint={ti("withTakeoffHint")}>
              {ti("withTakeoff", { rooms: takeoff.file.rooms.length, sheets: takeoff.file.sheets.length })}
            </Option>
          ) : null}
          {kept.some((l) => l.note) ? (
            <Option checked={notesToClient} onChange={setNotesToClient} hint={ti("notesToClientHint")}>
              {ti("notesToClient")}
            </Option>
          ) : null}
          <InlineError error={error} />
          <div className="flex justify-end">
            <Button
              type="submit"
              loading={creating}
              disabled={reading || !kept.length || unresolved.length > 0 || (target === "ESTIMATE" && blocked)}
            >
              {ti("create")}
            </Button>
          </div>
        </form>
      </Card>
    </>
  );
}

function Option({
  checked,
  onChange,
  hint,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
      <Checkbox className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-ink-900">{children}</span>
        <span className="block text-xs leading-5 text-ink-500">{hint}</span>
      </span>
    </label>
  );
}
