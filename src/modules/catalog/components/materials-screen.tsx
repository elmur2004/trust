"use client";
import { Archive, ArchiveRestore, Download, Percent, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { SelectionBar } from "@/components/trust/selection-bar";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { Sparkline } from "@/components/trust/sparkline";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, useUrlParams, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { D } from "@/lib/money";
import {
  addMaterialPriceAction,
  bulkAdjustPricesAction,
  materialIdsAction,
  previewBulkPricesAction,
  priceHistoryAction,
  saveMaterialAction,
  setActiveAction,
} from "../actions";
import type { MaterialRow } from "../repo";
import { Scheduled, useLaterPrices, type OfferLater } from "./later-prices";

type L = { id: string; nameAr: string };
type Unit = L & { isActive: boolean };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

export function MaterialsScreen({
  rows,
  total,
  page,
  pageSize,
  regions,
  suppliers,
  units,
  canEdit,
}: {
  rows: MaterialRow[];
  total: number;
  page: number;
  pageSize: number;
  regions: L[];
  suppliers: { id: string; name: string }[];
  /** Archived ones too: a material keeps the units it has. */
  units: Unit[];
  canEdit: boolean;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { sp, set } = useUrlParams();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<MaterialRow | "new" | null>(null);
  const [priceFor, setPriceFor] = useState<MaterialRow | null>(null);
  const [bulk, setBulk] = useState(false);
  const { run, pending } = useActionRunner();
  const [offerLater, laterDialog] = useLaterPrices("price");
  const showArchived = sp.get("archived") === "true";
  const allSelected = rows.length > 0 && rows.every((r) => sel.has(r.id));

  const toggleAll = (on: boolean) => {
    const n = new Set(sel);
    for (const r of rows) {
      if (on) n.add(r.id);
      else n.delete(r.id);
    }
    setSel(n);
  };

  return (
    <>
      <FilterBar
        search={<SearchBox placeholder={t("materials.searchPlaceholder")} />}
        action={
          <>
            <Button asChild variant="secondary" size="icon">
              <a
                href="/api/catalog/export?kind=materials"
                download
                aria-label={t("materials.export")}
                title={t("materials.export")}
              >
                <Download aria-hidden />
              </a>
            </Button>
            {canEdit ? (
              <Button onClick={() => setSheet("new")}>
                <Plus aria-hidden />
                {t("materials.new")}
              </Button>
            ) : null}
          </>
        }
      >
        <label className="flex items-center gap-2 text-sm text-ink-700 pointer-coarse:min-h-11">
          <Checkbox checked={showArchived} onChange={(e) => set({ archived: e.target.checked ? "true" : null })} />
          {tc("showArchived")}
        </label>
      </FilterBar>

      <p className="mb-3 text-sm text-ink-500">
        {t("materials.count", { n: total })}
        {canEdit && rows.length > 0 ? <span className="block">{t("materials.inlineHint")}</span> : null}
      </p>
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("materials.empty")} />
          </ListEmpty>
        ) : (
          <Table caption={t("materials.title")}>
            <THead>
              <tr>
                {canEdit ? (
                  <Th className="w-10">
                    <label className="-m-2 grid size-9 cursor-pointer place-items-center pointer-coarse:size-11">
                      <Checkbox
                        aria-label={tc("selectAll")}
                        checked={allSelected}
                        onChange={(e) => toggleAll(e.target.checked)}
                      />
                    </label>
                  </Th>
                ) : null}
                <Th pin>{t("materials.title")}</Th>
                <Th>{t("materials.baseUnit")}</Th>
                <Th numeric>{t("materials.defaultWaste")}</Th>
                <Th numeric>{t("global")}</Th>
                {regions.map((r) => (
                  <Th key={r.id} numeric>
                    {r.nameAr}
                  </Th>
                ))}
                <Th>{t("materials.trend")}</Th>
                <Th>
                  <span className="sr-only">{tc("actions")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((m) => (
                <Tr
                  key={m.id}
                  className={m.isActive ? undefined : "opacity-60"}
                  data-testid={`material-row-${m.code ?? m.id}`}
                >
                  {canEdit ? (
                    <Td>
                      <label className="-m-2 grid size-9 cursor-pointer place-items-center pointer-coarse:size-11">
                        <Checkbox
                          aria-label={m.nameAr}
                          checked={sel.has(m.id)}
                          onChange={(e) => {
                            const n = new Set(sel);
                            if (e.target.checked) n.add(m.id);
                            else n.delete(m.id);
                            setSel(n);
                          }}
                        />
                      </label>
                    </Td>
                  ) : null}
                  <Td pin className="min-w-44">
                    <button
                      type="button"
                      className="text-start font-medium text-ink-900 hover:underline"
                      onClick={() => setSheet(m)}
                    >
                      {m.nameAr}
                    </button>
                    <span className="mt-0.5 flex gap-2 text-xs text-ink-500">
                      {m.code ? <bdi dir="ltr">{m.code}</bdi> : null}
                      {m.usedIn ? <span>{t("materials.usedIn", { n: m.usedIn })}</span> : null}
                      {!m.isActive ? <StatusChip>{tc("archived")}</StatusChip> : null}
                    </span>
                  </Td>
                  <Td className="text-ink-500">{m.baseUnit.nameAr}</Td>
                  <Td numeric>{m.defaultWastePct}%</Td>
                  {[{ id: "", nameAr: t("global") }, ...regions].map((region) => (
                    <Td key={region.id || "g"} numeric>
                      <PriceCell material={m} region={region} canEdit={canEdit && m.isActive} onLater={offerLater} />
                    </Td>
                  ))}
                  <Td>
                    <Sparkline values={m.history.map((h) => h.price)} label={`${t("materials.trend")} — ${m.nameAr}`} />
                  </Td>
                  <Td className="text-end whitespace-nowrap">
                    {canEdit ? (
                      <>
                        <Button variant="tonal" size="sm" onClick={() => setPriceFor(m)}>
                          {t("materials.addPrice")}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${m.isActive ? tc("archive") : tc("restore")} — ${m.nameAr}`}
                          disabled={pending}
                          onClick={() =>
                            run(
                              () => setActiveAction({ kind: "material", id: m.id, active: !m.isActive }),
                              () => toast.success(tc("saved")),
                            )
                          }
                        >
                          {m.isActive ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
                        </Button>
                      </>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <Pager
          page={page}
          total={total}
          pageSize={pageSize}
          labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
        />
      </Card>
      <SelectionBar count={sel.size} onClear={() => setSel(new Set())}>
        {sel.size < total ? (
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(
                () => materialIdsAction({ q: sp.get("q") ?? undefined, includeArchived: showArchived }),
                (ids) => setSel(new Set(ids)),
              )
            }
          >
            {t("materials.selectMatching", { n: total })}
          </Button>
        ) : null}
        <Button variant="gold" onClick={() => setBulk(true)}>
          <Percent aria-hidden />
          {t("materials.bulk")}
        </Button>
      </SelectionBar>

      <Sheet open={sheet !== null} onOpenChange={(o) => !o && setSheet(null)}>
        {sheet ? (
          <MaterialSheet
            key={sheet === "new" ? "new" : sheet.id}
            material={sheet === "new" ? null : sheet}
            units={units}
            regions={regions}
            canEdit={canEdit}
            onDone={() => setSheet(null)}
          />
        ) : null}
      </Sheet>

      <Dialog open={priceFor !== null} onOpenChange={(o) => !o && setPriceFor(null)}>
        {priceFor ? (
          <PriceDialog
            material={priceFor}
            regions={regions}
            suppliers={suppliers}
            units={units}
            onLater={offerLater}
            onDone={() => setPriceFor(null)}
          />
        ) : null}
      </Dialog>

      <Dialog open={bulk} onOpenChange={setBulk}>
        {bulk ? (
          <BulkDialog
            count={sel.size}
            regions={regions}
            suppliers={suppliers}
            preview={(v) => previewBulkPricesAction({ materialIds: [...sel], ...v })}
            onSubmit={(v) => bulkAdjustPricesAction({ materialIds: [...sel], ...v })}
            onDone={() => {
              setBulk(false);
              setSel(new Set());
            }}
          />
        ) : null}
      </Dialog>
      {laterDialog}
    </>
  );
}

/** Where a price came from, in words: typed by hand, a bulk change, or an imported sheet. */
function sourceLabel(source: string | null, t: (key: string) => string) {
  const kind = source?.split(":")[0];
  return kind === "manual" || kind === "bulk" || kind === "import" ? t(`materials.sources.${kind}`) : "—";
}

/** "100" and "100.00" are the same price; text that isn't a number goes to the server to be refused. */
const samePrice = (typed: string, shown: string | undefined) => {
  if (!shown) return false;
  try {
    return D(typed).eq(D(shown));
  } catch {
    return false;
  }
};

/**
 * One price of the grid, edited in place: Enter or leaving the field saves a dated price from today (no supplier, so it
 * is the one the grid and costing then use), Esc cancels. The old price stays in the history.
 */
/** Exported for its tests. */
export function PriceCell({
  material,
  region,
  canEdit,
  onLater,
}: {
  material: MaterialRow;
  region: L;
  canEdit: boolean;
  onLater: OfferLater;
}) {
  const t = useTranslations("catalog.materials");
  const { run, pending } = useActionRunner();
  const [draft, setDraft] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  /** Closing the field by key can blur it once more: that blur must not save. */
  const closed = useRef(false);
  const price = material.current[region.id];
  const next = material.scheduled[region.id];
  useEffect(() => {
    if (draft !== null || !refocus.current) return;
    refocus.current = false;
    button.current?.focus();
  }, [draft]);
  const leave = () => {
    closed.current = true;
    refocus.current = true;
    setDraft(null);
  };
  // leaving by a tap or Tab saves too: a phone's number pad has no Enter key. The focus stays where the person went.
  const commit = (typed: string, keepFocus: boolean) => {
    const done = keepFocus ? leave : () => setDraft(null);
    const unitPrice = typed.trim();
    if (!unitPrice || samePrice(unitPrice, price?.price)) return done();
    run(
      () =>
        addMaterialPriceAction({
          materialId: material.id,
          regionId: region.id,
          supplierId: "",
          unitPrice,
          effectiveFrom: today(),
        }),
      (r) => {
        toast.success(t("priceAdded"));
        done();
        onLater(r.id, r.unitPrice, r.later);
      },
    );
  };

  const value = price ? (
    <span className={price.inherited ? "text-ink-500" : undefined}>
      <MoneyText value={price.price} currency={false} />
    </span>
  ) : (
    <span className="text-ink-500">—</span>
  );
  const note = price?.inherited ? t("inherited") : price?.supplierName;

  if (draft !== null)
    return (
      <Input
        autoFocus
        aria-label={`${t("editCell")} — ${material.nameAr} — ${region.nameAr}`}
        value={draft}
        inputMode="decimal"
        dir="ltr"
        className="w-28 text-start tabular"
        readOnly={pending}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        enterKeyHint="done"
        onBlur={() => {
          if (!pending && !closed.current) commit(draft, false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            leave();
          }
          if (e.key !== "Enter" || pending) return;
          e.preventDefault();
          commit(draft, true);
        }}
      />
    );
  return (
    <>
      {canEdit ? (
        <button
          ref={button}
          type="button"
          className="-mx-2 min-w-12 rounded-lg px-2 py-1 hover:bg-gold-50 focus-visible:outline-2 focus-visible:outline-gold-500 ltr:text-end rtl:text-start pointer-coarse:min-h-11"
          aria-label={`${t("editCell")} — ${material.nameAr} — ${region.nameAr}: ${price?.price ?? t("noPrice")}`}
          onClick={() => {
            closed.current = false; // every opening starts clean
            setDraft(price?.price ?? "");
          }}
        >
          {value}
        </button>
      ) : (
        value
      )}
      {note ? <span className="block text-xs text-ink-500">{note}</span> : null}
      {next ? <Scheduled from={next.effectiveFrom} value={next.price} /> : null}
    </>
  );
}

function MaterialSheet({
  material,
  units,
  regions,
  canEdit,
  onDone,
}: {
  material: MaterialRow | null;
  units: Unit[];
  regions: L[];
  canEdit: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [baseUnitId, setBase] = useState(material?.baseUnit.id ?? "");
  const [conv, setConv] = useState(material?.conversions ?? []);
  const used = new Set([
    material?.baseUnit.id,
    material?.purchaseUnitId,
    ...(material?.conversions.map((c) => c.fromUnitId) ?? []),
  ]);
  const choices = units.filter((u) => u.isActive || used.has(u.id));
  const [history, setHistory] = useState<
    | {
        id: string;
        unitPrice: string;
        effectiveFrom: string;
        regionName: string | null;
        supplierName: string | null;
        source: string | null;
      }[]
    | null
  >(null);
  const hist = useActionRunner();
  useEffect(() => {
    if (material) hist.run(() => priceHistoryAction({ materialId: material.id }), setHistory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [material?.id]);

  return (
    <SheetContent closeLabel={tc("close")} wide>
      <form
        className="flex h-full flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          run(
            () =>
              saveMaterialAction({
                id: material?.id,
                code: s("code"),
                nameAr: s("nameAr"),
                nameEn: s("nameEn"),
                baseUnitId,
                purchaseUnitId: s("purchaseUnitId"),
                defaultWastePct: s("defaultWastePct") || "0",
                conversions: conv.filter((c) => c.fromUnitId && c.factor),
              }),
            () => {
              toast.success(t("materials.saved"));
              onDone();
            },
            { inline: true },
          );
        }}
      >
        <SheetHeader>
          <SheetTitle>{material?.nameAr ?? t("materials.new")}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <Field id="m-nameAr" label={t("nameAr")} className="sm:col-span-2">
              <Input id="m-nameAr" name="nameAr" defaultValue={material?.nameAr} required />
            </Field>
            <Field id="m-code" label={t("code")}>
              <Input id="m-code" name="code" defaultValue={material?.code ?? ""} dir="ltr" className="text-start" />
            </Field>
            <Field id="m-nameEn" label={t("nameEn")}>
              <Input
                id="m-nameEn"
                name="nameEn"
                defaultValue={material?.nameEn ?? ""}
                dir="ltr"
                className="text-start"
              />
            </Field>
            <Field id="m-base" label={t("materials.baseUnit")} hint={t("materials.baseUnitHint")}>
              <NativeSelect id="m-base" value={baseUnitId} onChange={(e) => setBase(e.target.value)} required>
                <option value="" disabled>
                  {t("unit")}
                </option>
                {choices.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="m-purchase" label={t("materials.purchaseUnit")}>
              <NativeSelect id="m-purchase" name="purchaseUnitId" defaultValue={material?.purchaseUnitId ?? ""}>
                <option value="">{tc("none")}</option>
                {choices.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="m-waste" label={t("materials.defaultWaste")}>
              <Input
                id="m-waste"
                name="defaultWastePct"
                defaultValue={material?.defaultWastePct ?? "0"}
                inputMode="decimal"
                dir="ltr"
                className="text-start tabular"
              />
            </Field>
            <fieldset className="space-y-2 sm:col-span-2">
              <legend className="text-sm font-medium text-ink-900">{t("materials.conversions")}</legend>
              <p className="text-xs text-ink-500">{t("materials.conversionHint")}</p>
              {conv.map((c, i) => (
                <div key={i} className="flex items-end gap-2">
                  <NativeSelect
                    aria-label={t("unit")}
                    value={c.fromUnitId}
                    onChange={(e) => setConv(conv.map((x, j) => (j === i ? { ...x, fromUnitId: e.target.value } : x)))}
                  >
                    <option value="">{t("unit")}</option>
                    {choices
                      .filter((u) => u.id !== baseUnitId)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.nameAr}
                        </option>
                      ))}
                  </NativeSelect>
                  <span className="pb-3 text-ink-500">=</span>
                  <Input
                    aria-label={t("materials.factor")}
                    value={c.factor}
                    inputMode="decimal"
                    dir="ltr"
                    className="w-32 text-start tabular"
                    onChange={(e) => setConv(conv.map((x, j) => (j === i ? { ...x, factor: e.target.value } : x)))}
                  />
                  <span className="pb-3 text-sm text-ink-500">{units.find((u) => u.id === baseUnitId)?.nameAr}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tc("remove")}
                    onClick={() => setConv(conv.filter((_, j) => j !== i))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConv([...conv, { fromUnitId: "", factor: "" }])}
              >
                <Plus aria-hidden />
                {t("materials.addConversion")}
              </Button>
            </fieldset>
          </fieldset>
          <InlineError error={error} />
          {material && Object.keys(material.scheduled).length ? (
            <section aria-label={t("later.heading")} className="pt-2">
              <h3 className="mb-2 text-sm font-medium text-ink-900">{t("later.heading")}</h3>
              <ul className="space-y-2 text-sm">
                {[{ id: "", nameAr: t("global") }, ...regions].map((r) => {
                  const next = material.scheduled[r.id];
                  const now = material.current[r.id];
                  return next ? (
                    <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-ink-900">{r.nameAr}</span>
                      <span className="text-end">
                        {now ? <MoneyText value={now.price} /> : "—"}
                        <Scheduled from={next.effectiveFrom} value={next.price} />
                      </span>
                    </li>
                  ) : null;
                })}
              </ul>
            </section>
          ) : null}
          {history ? (
            <section aria-label={t("materials.history")} className="pt-2">
              <h3 className="mb-2 text-sm font-medium text-ink-900">{t("materials.history")}</h3>
              <Table stack caption={t("materials.history")}>
                <THead>
                  <tr>
                    <Th>{t("effectiveFrom")}</Th>
                    <Th>{t("region")}</Th>
                    <Th>{t("supplier")}</Th>
                    <Th numeric>{t("price")}</Th>
                    <Th>{t("materials.source")}</Th>
                  </tr>
                </THead>
                <TBody>
                  {history.map((h) => (
                    <Tr key={h.id}>
                      <Td className="text-ink-900 tabular" lead>
                        <DateText value={h.effectiveFrom} />
                        {h.effectiveFrom > today() ? (
                          <StatusChip tone="warning" className="ms-2">
                            {t("later.chip")}
                          </StatusChip>
                        ) : null}
                      </Td>
                      <Td label={t("region")}>{h.regionName ?? t("global")}</Td>
                      <Td label={t("supplier")}>{h.supplierName ?? "—"}</Td>
                      <Td numeric label={t("price")}>
                        <MoneyText value={h.unitPrice} />
                      </Td>
                      <Td className="text-xs text-ink-500" label={t("materials.source")}>
                        {sourceLabel(h.source, t)}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </section>
          ) : null}
        </SheetBody>
        {canEdit ? (
          <SheetFooter>
            <Button type="submit" loading={pending}>
              {tc("save")}
            </Button>
          </SheetFooter>
        ) : null}
      </form>
    </SheetContent>
  );
}

function PriceDialog({
  material,
  regions,
  suppliers,
  units,
  onLater,
  onDone,
}: {
  material: MaterialRow;
  regions: L[];
  suppliers: { id: string; name: string }[];
  units: L[];
  onLater: OfferLater;
  onDone: () => void;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const priceUnits = [
    material.baseUnit,
    ...material.conversions.map((c) => units.find((u) => u.id === c.fromUnitId)).filter((u): u is L => !!u),
  ];
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>
        {t("materials.addPrice")} — {material.nameAr}
      </DialogTitle>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          run(
            () =>
              addMaterialPriceAction({
                materialId: material.id,
                regionId: s("regionId"),
                supplierId: s("supplierId"),
                unitPrice: s("unitPrice"),
                priceUnitId: s("priceUnitId"),
                effectiveFrom: s("effectiveFrom"),
              }),
            (r) => {
              toast.success(t("materials.priceAdded"));
              onDone();
              // the answer is per base unit, whichever unit the form was filled in
              onLater(r.id, r.unitPrice, r.later);
            },
            { inline: true },
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="p-price" label={t("price")}>
            <Input
              id="p-price"
              name="unitPrice"
              inputMode="decimal"
              dir="ltr"
              className="text-start tabular"
              required
              autoFocus
            />
          </Field>
          <Field id="p-unit" label={t("materials.priceUnit")}>
            <NativeSelect id="p-unit" name="priceUnitId" defaultValue={material.baseUnit.id}>
              {priceUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="p-region" label={t("region")}>
            <NativeSelect id="p-region" name="regionId" defaultValue="">
              <option value="">{t("global")}</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="p-supplier" label={t("supplier")}>
            <NativeSelect id="p-supplier" name="supplierId" defaultValue="">
              <option value="">{t("noSupplier")}</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="p-from" label={t("effectiveFrom")}>
            <DateInput id="p-from" name="effectiveFrom" defaultValue={today()} required />
          </Field>
        </div>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

export function BulkDialog({
  count,
  title,
  hint,
  regions,
  suppliers,
  preview,
  onSubmit,
  onDone,
}: {
  count: number;
  title?: string;
  hint?: string;
  regions: L[];
  suppliers?: { id: string; name: string }[];
  /** How many of the series have a price dated after the chosen date. */
  preview: (v: {
    effectiveFrom: string;
    regionId: string;
    supplierId?: string;
  }) => ReturnType<typeof previewBulkPricesAction>;
  onSubmit: (v: {
    clientMutationId: string;
    pct: string;
    effectiveFrom: string;
    regionId: string;
    supplierId?: string;
    includeLater: boolean;
  }) => ReturnType<typeof bulkAdjustPricesAction>;
  onDone: () => void;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  // one id per dialog: a double click or a retry returns the first result (no compounding)
  const [mutationId] = useState(() => crypto.randomUUID());
  const { run, pending, error } = useActionRunner();
  const [from, setFrom] = useState(today);
  const [regionId, setRegionId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [scheduled, setScheduled] = useState(0);
  const [includeLater, setIncludeLater] = useState(false);
  useEffect(() => {
    if (!from) return;
    let stale = false;
    void preview({ effectiveFrom: from, regionId, supplierId: suppliers ? supplierId : undefined }).then((r) => {
      if (!stale) setScheduled(r.ok ? r.data.scheduled : 0);
    });
    return () => {
      stale = true;
    };
    // `preview` is rebuilt on every render of the parent; the inputs are what matter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, regionId, supplierId]);
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{title ?? t("materials.bulkTitle", { n: count })}</DialogTitle>
      <DialogDescription>{hint ?? t("materials.pctHint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          run(
            () =>
              onSubmit({
                clientMutationId: mutationId,
                pct: s("pct"),
                effectiveFrom: s("effectiveFrom"),
                regionId: s("regionId"),
                supplierId: suppliers ? s("supplierId") : undefined,
                includeLater: scheduled > 0 && includeLater,
              }),
            (r) => {
              toast.success(t("materials.bulkDone", { n: r.created }));
              onDone();
            },
            { inline: true },
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="b-pct" label={t("materials.pct")}>
            <Input
              id="b-pct"
              name="pct"
              inputMode="decimal"
              dir="ltr"
              className="text-start tabular"
              required
              autoFocus
              placeholder="7"
            />
          </Field>
          <Field id="b-from" label={t("effectiveFrom")}>
            <DateInput id="b-from" name="effectiveFrom" value={from} onValueChange={setFrom} required />
          </Field>
          <Field id="b-region" label={t("region")}>
            <NativeSelect id="b-region" name="regionId" value={regionId} onChange={(e) => setRegionId(e.target.value)}>
              <option value="">{tc("all")}</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {suppliers ? (
            <Field id="b-supplier" label={t("supplier")}>
              <NativeSelect
                id="b-supplier"
                name="supplierId"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
              >
                <option value="">{tc("all")}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
        </div>
        {scheduled > 0 ? (
          <div className="rounded-panel bg-warning-50 px-4 py-3 text-sm text-warning-700">
            <p>{t("later.bulkCount", { n: scheduled })}</p>
            <label className="mt-1 flex items-center gap-2 pointer-coarse:min-h-11">
              <Checkbox checked={includeLater} onChange={(e) => setIncludeLater(e.target.checked)} />
              {t("later.bulkInclude")}
            </label>
          </div>
        ) : null}
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {t("materials.bulkApply")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
