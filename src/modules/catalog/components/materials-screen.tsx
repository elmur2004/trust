"use client";
import { Archive, ArchiveRestore, Percent, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { SelectionBar } from "@/components/trust/selection-bar";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { Sparkline } from "@/components/trust/sparkline";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { SearchBox, useUrlParams, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import {
  addMaterialPriceAction,
  bulkAdjustPricesAction,
  priceHistoryAction,
  saveMaterialAction,
  setActiveAction,
} from "../actions";
import type { MaterialRow } from "../repo";

type L = { id: string; nameAr: string };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

export function MaterialsScreen({
  rows,
  regions,
  suppliers,
  units,
  canEdit,
}: {
  rows: MaterialRow[];
  regions: L[];
  suppliers: { id: string; name: string }[];
  units: L[];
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
  const showArchived = sp.get("archived") === "true";
  const allSelected = rows.length > 0 && rows.every((r) => sel.has(r.id));

  return (
    <>
      <FilterBar
        search={<SearchBox placeholder={t("materials.searchPlaceholder")} />}
        action={
          canEdit ? (
            <Button onClick={() => setSheet("new")}>
              <Plus aria-hidden />
              {t("materials.new")}
            </Button>
          ) : null
        }
      >
        <label className="flex items-center gap-2 text-sm text-ink-700 pointer-coarse:min-h-11">
          <Checkbox checked={showArchived} onChange={(e) => set({ archived: e.target.checked ? "true" : null })} />
          {tc("showArchived")}
        </label>
      </FilterBar>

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
                        onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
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
                  {["", ...regions.map((r) => r.id)].map((rid) => (
                    <Td key={rid || "g"} numeric>
                      {m.current[rid] ? (
                        <span title={m.current[rid]!.supplierName ?? undefined}>
                          <MoneyText value={m.current[rid]!.price} currency={false} />
                        </span>
                      ) : (
                        <span className="text-ink-500">—</span>
                      )}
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
      </Card>
      <SelectionBar count={sel.size} onClear={() => setSel(new Set())}>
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
            onSubmit={(v) => bulkAdjustPricesAction({ materialIds: [...sel], ...v })}
            onDone={() => {
              setBulk(false);
              setSel(new Set());
            }}
          />
        ) : null}
      </Dialog>
    </>
  );
}

function MaterialSheet({
  material,
  units,
  canEdit,
  onDone,
}: {
  material: MaterialRow | null;
  units: L[];
  canEdit: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [baseUnitId, setBase] = useState(material?.baseUnit.id ?? "");
  const [conv, setConv] = useState(material?.conversions ?? []);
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
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="m-purchase" label={t("materials.purchaseUnit")}>
              <NativeSelect id="m-purchase" name="purchaseUnitId" defaultValue={material?.purchaseUnitId ?? ""}>
                <option value="">{tc("none")}</option>
                {units.map((u) => (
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
                    {units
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
                      </Td>
                      <Td label={t("region")}>{h.regionName ?? t("global")}</Td>
                      <Td label={t("supplier")}>{h.supplierName ?? "—"}</Td>
                      <Td numeric label={t("price")}>
                        <MoneyText value={h.unitPrice} />
                      </Td>
                      <Td className="text-xs text-ink-500" label={t("materials.source")}>
                        <bdi dir="ltr">{h.source?.split(":")[0] ?? ""}</bdi>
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
  onDone,
}: {
  material: MaterialRow;
  regions: L[];
  suppliers: { id: string; name: string }[];
  units: L[];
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
            () => {
              toast.success(t("materials.priceAdded"));
              onDone();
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
  regions,
  suppliers,
  onSubmit,
  onDone,
}: {
  count: number;
  title?: string;
  regions: L[];
  suppliers?: { id: string; name: string }[];
  onSubmit: (v: {
    clientMutationId: string;
    pct: string;
    effectiveFrom: string;
    regionId: string;
    supplierId?: string;
  }) => ReturnType<typeof bulkAdjustPricesAction>;
  onDone: () => void;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  // one id per dialog: a double click or a retry returns the first result (no compounding)
  const [mutationId] = useState(() => crypto.randomUUID());
  const { run, pending, error } = useActionRunner();
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{title ?? t("materials.bulkTitle", { n: count })}</DialogTitle>
      <DialogDescription>{t("materials.pctHint")}</DialogDescription>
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
            <DateInput id="b-from" name="effectiveFrom" defaultValue={today()} required />
          </Field>
          <Field id="b-region" label={t("region")}>
            <NativeSelect id="b-region" name="regionId" defaultValue="">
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
              <NativeSelect id="b-supplier" name="supplierId" defaultValue="">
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
