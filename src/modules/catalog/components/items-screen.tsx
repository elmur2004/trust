"use client";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter, useUrlParams, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useActionRunner } from "@/lib/actions/use-action";
import { cn } from "@/lib/utils";
import {
  addLaborRateAction,
  getItemAction,
  saveItemAction,
  searchMaterialsAction,
  setItemComponentsAction,
} from "../actions";
import type { CostDto } from "../dto";
import type { CategoryNode, ItemDetail, ItemRow } from "../repo";

type Lookup = { id: string; nameAr: string };
interface Props {
  page: { rows: ItemRow[]; total: number; pageSize: number };
  filter: { categoryId: string | null; regionId: string | null; page: number };
  categories: CategoryNode[];
  suppliers: { id: string; name: string }[];
  units: { id: string; nameAr: string; code: string }[];
  regions: Lookup[];
  contractors: { id: string; name: string; regionIds: string[] }[];
  canEdit: boolean;
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

export function CostFlags({ cost }: { cost: CostDto | null }) {
  const t = useTranslations("catalog.items.flags");
  if (!cost?.missingPrice) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {cost.missing.labor ? <StatusChip tone="danger">{t("missingLabor")}</StatusChip> : null}
      {cost.missing.materials.length ? <StatusChip tone="danger">{t("missingMaterial")}</StatusChip> : null}
      {cost.missing.fixed ? <StatusChip tone="danger">{t("missingFixed")}</StatusChip> : null}
    </span>
  );
}

export function ItemsScreen(p: Props) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { sp, set } = useUrlParams();
  const [open, setOpen] = useState<{ id: string | null } | null>(null);
  const tops = p.categories.filter((c) => !c.parentId);
  const missingOn = sp.get("missing") === "true";

  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside aria-label={t("category")} className="hidden min-w-0 lg:block">
        <Card className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto p-2 md:p-2">
          <ul className="space-y-0.5 text-sm">
            <li>
              <CatLink active={!p.filter.categoryId} onClick={() => set({ categoryId: null })}>
                {t("items.allCategories")}
              </CatLink>
            </li>
            {tops.map((top) => (
              <li key={top.id}>
                <CatLink
                  active={p.filter.categoryId === top.id}
                  onClick={() => set({ categoryId: top.id })}
                  count={top.itemCount}
                >
                  {top.nameAr}
                </CatLink>
                <ul>
                  {p.categories
                    .filter((c) => c.parentId === top.id)
                    .map((c) => (
                      <li key={c.id}>
                        <CatLink
                          active={p.filter.categoryId === c.id}
                          onClick={() => set({ categoryId: c.id })}
                          count={c.itemCount}
                          sub
                        >
                          {c.nameAr}
                        </CatLink>
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        </Card>
      </aside>

      <div className="min-w-0 space-y-4">
        <FilterBar
          below
          search={<SearchBox placeholder={t("items.searchPlaceholder")} />}
          action={
            p.canEdit ? (
              <Button onClick={() => setOpen({ id: null })}>
                <Plus aria-hidden />
                {t("items.new")}
              </Button>
            ) : null
          }
        >
          {/* the category tree beside the list has no room here: the same filter as a list */}
          <SelectFilter
            param="categoryId"
            label={t("category")}
            allLabel={t("items.allCategories")}
            className="lg:hidden"
            options={tops.flatMap((top) => [
              { value: top.id, label: top.nameAr },
              ...p.categories
                .filter((c) => c.parentId === top.id)
                .map((c) => ({ value: c.id, label: `${top.nameAr} — ${c.nameAr}` })),
            ])}
          />
          <SelectFilter
            param="supplierId"
            label={t("supplier")}
            allLabel={t("items.allSuppliers")}
            options={p.suppliers.map((s) => ({ value: s.id, label: s.name }))}
          />
          <SelectFilter
            param="mode"
            label={t("items.mode")}
            allLabel={t("items.allModes")}
            options={(["BOM_PLUS_LABOR", "FIXED"] as const).map((m) => ({ value: m, label: t(`items.modes.${m}`) }))}
          />
          <SelectFilter
            param="regionId"
            label={t("items.costIn")}
            allLabel={`${t("items.costIn")}: ${t("global")}`}
            options={p.regions.map((r) => ({ value: r.id, label: `${t("items.costIn")}: ${r.nameAr}` }))}
          />
          <Button
            variant={missingOn ? "tonal" : "secondary"}
            aria-pressed={missingOn}
            onClick={() => set({ missing: missingOn ? null : "true" })}
          >
            <AlertTriangle aria-hidden />
            {t("items.missingFilter")}
          </Button>
        </FilterBar>

        <Card className="overflow-clip p-0 md:p-0">
          {p.page.rows.length === 0 ? (
            <ListEmpty>
              <EmptyState title={t("items.empty")} body={t("items.emptyBody")} />
            </ListEmpty>
          ) : (
            <Table stack caption={t("items.title")} style={{ "--stack-cols": 3 } as CSSProperties}>
              <THead>
                <tr>
                  <Th>{t("items.title")}</Th>
                  <Th>{t("category")}</Th>
                  <Th>{t("unit")}</Th>
                  <Th numeric>{t("items.materials")}</Th>
                  <Th numeric>{t("items.labor")}</Th>
                  <Th numeric>{t("items.unitCost")}</Th>
                  <Th>
                    <span className="sr-only">{tc("actions")}</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {p.page.rows.map((r) => (
                  <Tr
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => setOpen({ id: r.id })}
                    data-testid={`item-row-${r.code ?? r.id}`}
                  >
                    <Td className="min-w-56" lead>
                      <button type="button" className="text-start font-medium text-ink-900 hover:underline">
                        {r.nameAr}
                      </button>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-500">
                        {r.code ? <bdi dir="ltr">{r.code}</bdi> : null}
                        {r.supplier ? <StatusChip tone="info">{r.supplier.name}</StatusChip> : null}
                        {r.pricingMode === "FIXED" ? (
                          <StatusChip tone="gold">{t("items.modes.FIXED")}</StatusChip>
                        ) : null}
                      </span>
                    </Td>
                    <Td className="text-ink-500" label={t("category")}>
                      {r.categoryName}
                    </Td>
                    <Td className="text-ink-500" label={t("unit")}>
                      {r.unit.nameAr}
                    </Td>
                    <Td numeric wideOnly>
                      {r.cost ? <MoneyText value={r.cost.materialUnitCost} currency={false} /> : null}
                    </Td>
                    <Td numeric wideOnly>
                      {r.cost && r.pricingMode !== "FIXED" ? (
                        <MoneyText value={r.cost.laborUnitCost} currency={false} />
                      ) : null}
                    </Td>
                    <Td numeric className="font-medium text-ink-900" label={t("items.unitCost")}>
                      {r.cost ? <MoneyText value={r.cost.unitCost} /> : null}
                    </Td>
                    <Td>
                      <CostFlags cost={r.cost} />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
          <Pager
            page={p.filter.page}
            total={p.page.total}
            pageSize={p.page.pageSize}
            labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
          />
        </Card>
      </div>

      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open ? <ItemDrawer key={open.id ?? "new"} id={open.id} {...p} onCreated={(id) => setOpen({ id })} /> : null}
      </Sheet>
    </div>
  );
}

function CatLink({
  active,
  onClick,
  children,
  count,
  sub,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  count?: number;
  sub?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active || undefined}
      className={cn(
        "flex w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-start transition-colors",
        sub && "ps-7 text-ink-500",
        active ? "bg-ink-950 text-cream" : "hover:bg-ink-100",
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      {count !== undefined ? (
        <span className={cn("text-xs tabular", active ? "text-cream" : "text-ink-500")}>{count}</span>
      ) : null}
    </button>
  );
}

function ItemDrawer({ id, onCreated, ...p }: Props & { id: string | null; onCreated: (id: string) => void }) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [preview, setPreview] = useState<{ regionId: string; contractorId: string }>({
    regionId: p.filter.regionId ?? "",
    contractorId: "",
  });
  const { run } = useActionRunner();

  const load = useCallback(
    (itemId: string, pv = preview) =>
      run(
        () => getItemAction({ id: itemId, regionId: pv.regionId || null, contractorId: pv.contractorId || null }),
        (d) => setItem(d),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  );
  useEffect(() => {
    if (id) load(id);
  }, [id, load]);

  return (
    <SheetContent closeLabel={tc("close")} wide>
      <SheetHeader>
        <SheetTitle>{id ? (item?.nameAr ?? t("items.title")) : t("items.new")}</SheetTitle>
        {item ? (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
            {item.code ? <bdi dir="ltr">{item.code}</bdi> : null}
            <span>{t("items.revision", { n: item.revision })}</span>
            <CostFlags cost={item.cost} />
          </p>
        ) : null}
      </SheetHeader>
      {id && !item ? (
        <SheetBody>
          <Skeleton className="h-10" />
          <Skeleton className="h-40" />
        </SheetBody>
      ) : (
        <Tabs defaultValue="details" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="px-6">
            <TabsTrigger value="details">{tc("details")}</TabsTrigger>
            {item ? (
              <>
                <TabsTrigger value="bom" disabled={item.pricingMode === "FIXED"}>
                  {t("items.components")}
                </TabsTrigger>
                <TabsTrigger value="labor" disabled={item.pricingMode === "FIXED"}>
                  {t("items.laborRates")}
                </TabsTrigger>
                <TabsTrigger value="cost">{t("items.costBreakdown")}</TabsTrigger>
              </>
            ) : null}
          </TabsList>
          <TabsContent value="details" className="flex min-h-0 flex-1 flex-col">
            <DetailsForm
              item={item}
              {...p}
              onSaved={(newId) => {
                if (!id) onCreated(newId);
                else load(newId);
              }}
            />
          </TabsContent>
          {item ? (
            <>
              <TabsContent value="bom" className="flex min-h-0 flex-1 flex-col">
                <BomEditor item={item} canEdit={p.canEdit} onSaved={() => load(item.id)} />
              </TabsContent>
              <TabsContent value="labor" className="flex min-h-0 flex-1 flex-col">
                <LaborPanel
                  item={item}
                  regions={p.regions}
                  contractors={p.contractors}
                  canEdit={p.canEdit}
                  onSaved={() => load(item.id)}
                />
              </TabsContent>
              <TabsContent value="cost" className="flex min-h-0 flex-1 flex-col">
                <SheetBody>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field id="pv-region" label={t("items.previewRegion")}>
                      <NativeSelect
                        id="pv-region"
                        value={preview.regionId}
                        onChange={(e) => {
                          const pv = { ...preview, regionId: e.target.value };
                          setPreview(pv);
                          load(item.id, pv);
                        }}
                      >
                        <option value="">{t("global")}</option>
                        {p.regions.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.nameAr}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                    <Field id="pv-contractor" label={t("items.previewContractor")}>
                      <NativeSelect
                        id="pv-contractor"
                        value={preview.contractorId}
                        onChange={(e) => {
                          const pv = { ...preview, contractorId: e.target.value };
                          setPreview(pv);
                          load(item.id, pv);
                        }}
                      >
                        <option value="">{t("noContractor")}</option>
                        {p.contractors.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                  </div>
                  <CostBreakdown cost={item.cost} />
                </SheetBody>
              </TabsContent>
            </>
          ) : null}
        </Tabs>
      )}
    </SheetContent>
  );
}

function DetailsForm({ item, onSaved, ...p }: Props & { item: ItemDetail | null; onSaved: (id: string) => void }) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [mode, setMode] = useState<"BOM_PLUS_LABOR" | "FIXED">(item?.pricingMode ?? "BOM_PLUS_LABOR");
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const s = (k: string) => String(f.get(k) ?? "");
        run(
          () =>
            saveItemAction({
              id: item?.id,
              code: s("code"),
              nameAr: s("nameAr"),
              nameEn: s("nameEn"),
              descriptionAr: s("descriptionAr"),
              clientLabelAr: s("clientLabelAr"),
              categoryId: s("categoryId"),
              unitId: s("unitId"),
              supplierId: s("supplierId"),
              pricingMode: mode,
              fixedUnitPrice: mode === "FIXED" ? s("fixedUnitPrice") : "",
            }),
          (r) => {
            toast.success(t("items.saved"));
            onSaved(r.id);
          },
          { inline: true },
        );
      }}
    >
      <SheetBody>
        <fieldset disabled={!p.canEdit} className="space-y-4">
          <Field id="i-nameAr" label={t("nameAr")}>
            <Input id="i-nameAr" name="nameAr" defaultValue={item?.nameAr} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="i-code" label={t("code")}>
              <Input id="i-code" name="code" defaultValue={item?.code ?? ""} dir="ltr" className="text-start" />
            </Field>
            <Field id="i-nameEn" label={t("nameEn")}>
              <Input id="i-nameEn" name="nameEn" defaultValue={item?.nameEn ?? ""} dir="ltr" className="text-start" />
            </Field>
            <Field id="i-cat" label={t("category")}>
              <NativeSelect
                id="i-cat"
                name="categoryId"
                defaultValue={item?.categoryId ?? p.filter.categoryId ?? ""}
                required
              >
                <option value="" disabled>
                  {t("category")}
                </option>
                {p.categories
                  .filter((c) => !c.parentId)
                  .flatMap((top) => [top, ...p.categories.filter((c) => c.parentId === top.id)])
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? `— ${c.nameAr}` : c.nameAr}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field id="i-unit" label={t("unit")}>
              <NativeSelect id="i-unit" name="unitId" defaultValue={item?.unitId ?? ""} required>
                <option value="" disabled>
                  {t("unit")}
                </option>
                {p.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="i-supplier" label={t("supplier")}>
              <NativeSelect id="i-supplier" name="supplierId" defaultValue={item?.supplierId ?? ""}>
                <option value="">{t("noSupplier")}</option>
                {p.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="i-mode" label={t("items.mode")}>
              <NativeSelect id="i-mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="BOM_PLUS_LABOR">{t("items.modes.BOM_PLUS_LABOR")}</option>
                <option value="FIXED">{t("items.modes.FIXED")}</option>
              </NativeSelect>
            </Field>
            {mode === "FIXED" ? (
              <Field id="i-fixed" label={t("items.fixedPrice")}>
                <Input
                  id="i-fixed"
                  name="fixedUnitPrice"
                  inputMode="decimal"
                  dir="ltr"
                  className="text-start tabular"
                  defaultValue={item?.fixedUnitPrice ?? ""}
                  required
                />
              </Field>
            ) : null}
          </div>
          <Field id="i-client" label={t("items.clientLabel")} hint={t("items.clientLabelHint")}>
            <Input id="i-client" name="clientLabelAr" defaultValue={item?.clientLabelAr ?? ""} />
          </Field>
          <Field id="i-desc" label={t("items.description")}>
            <Textarea id="i-desc" name="descriptionAr" defaultValue={item?.descriptionAr ?? ""} />
          </Field>
        </fieldset>
        <InlineError error={error} />
      </SheetBody>
      {p.canEdit ? (
        <SheetFooter>
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </SheetFooter>
      ) : null}
    </form>
  );
}

type BomRow = {
  materialId: string;
  label: string;
  unitName: string;
  qtyPerUnit: string;
  wastePct: string;
  defaultWastePct: string;
  isOptional: boolean;
};
type MaterialOption = ComboOption & { defaultWastePct: string; unitName: string };

function BomEditor({ item, canEdit, onSaved }: { item: ItemDetail; canEdit: boolean; onSaved: () => void }) {
  const t = useTranslations("catalog.items");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [rows, setRows] = useState<BomRow[]>(
    item.components.map((c) => ({
      materialId: c.materialId,
      label: c.materialName,
      unitName: c.unitName,
      qtyPerUnit: c.qtyPerUnit,
      wastePct: c.wastePct ?? "",
      defaultWastePct: c.defaultWastePct,
      isOptional: c.isOptional,
    })),
  );
  const search = useCallback(async (q: string): Promise<MaterialOption[]> => {
    const r = await searchMaterialsAction({ q, limit: 20 });
    return r.ok ? r.data : [];
  }, []);
  const patch = (i: number, p: Partial<BomRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  if (item.pricingMode === "FIXED")
    return (
      <SheetBody>
        <p className="text-sm text-ink-500">{t("noBomFixed")}</p>
      </SheetBody>
    );
  return (
    <>
      <SheetBody>
        <p className="text-sm text-ink-500">{t("componentsHint")}</p>
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.materialId} className="rounded-panel bg-surface-2 p-3 ring-1 ring-ink-200" data-testid="bom-row">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-ink-900">
                  {r.label} <span className="text-xs font-normal text-ink-500">({r.unitName})</span>
                </p>
                {canEdit ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${tc("remove")} — ${r.label}`}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                ) : null}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field id={`q-${i}`} label={t("qtyPerUnit")}>
                  <Input
                    id={`q-${i}`}
                    value={r.qtyPerUnit}
                    inputMode="decimal"
                    dir="ltr"
                    className="text-start tabular"
                    disabled={!canEdit}
                    onChange={(e) => patch(i, { qtyPerUnit: e.target.value })}
                  />
                </Field>
                <Field id={`w-${i}`} label={t("waste")}>
                  <Input
                    id={`w-${i}`}
                    value={r.wastePct}
                    placeholder={t("wasteDefault", { pct: r.defaultWastePct })}
                    inputMode="decimal"
                    dir="ltr"
                    className="text-start tabular"
                    disabled={!canEdit}
                    onChange={(e) => patch(i, { wastePct: e.target.value })}
                  />
                </Field>
                <label className="flex items-center gap-2 self-end pb-3 text-sm text-ink-700">
                  <Checkbox
                    checked={r.isOptional}
                    disabled={!canEdit}
                    onChange={(e) => patch(i, { isOptional: e.target.checked })}
                  />
                  {t("optional")}
                </label>
              </div>
            </li>
          ))}
        </ul>
        {canEdit ? (
          <Combobox<MaterialOption>
            value={null}
            aria-label={t("addComponent")}
            placeholder={`+ ${t("addComponent")}`}
            emptyText={tc("noResults")}
            loadingText={tc("searching")}
            search={search}
            onChange={(m) => {
              if (!m || rows.some((r) => r.materialId === m.id)) return;
              setRows((rs) => [
                ...rs,
                {
                  materialId: m.id,
                  label: m.label,
                  unitName: m.unitName,
                  qtyPerUnit: "1",
                  wastePct: "",
                  defaultWastePct: m.defaultWastePct,
                  isOptional: false,
                },
              ]);
            }}
          />
        ) : null}
        <InlineError error={error} />
      </SheetBody>
      {canEdit ? (
        <SheetFooter>
          <Button
            loading={pending}
            onClick={() =>
              run(
                () =>
                  setItemComponentsAction({
                    itemId: item.id,
                    components: rows.map((r) => ({
                      materialId: r.materialId,
                      qtyPerUnit: r.qtyPerUnit,
                      wastePct: r.wastePct,
                      isOptional: r.isOptional,
                    })),
                  }),
                () => {
                  toast.success(t("bomSaved"));
                  onSaved();
                },
                { inline: true },
              )
            }
          >
            {t("saveBom")}
          </Button>
        </SheetFooter>
      ) : null}
    </>
  );
}

function LaborPanel({
  item,
  regions,
  contractors,
  canEdit,
  onSaved,
}: {
  item: ItemDetail;
  regions: Lookup[];
  contractors: { id: string; name: string }[];
  canEdit: boolean;
  onSaved: () => void;
}) {
  const t = useTranslations("catalog");
  const { run, pending, error } = useActionRunner();
  return (
    <SheetBody>
      {canEdit ? (
        <form
          className="grid gap-3 rounded-panel bg-surface-2 p-4 ring-1 ring-ink-200 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const form = e.currentTarget;
            run(
              () =>
                addLaborRateAction({
                  itemId: item.id,
                  regionId: String(f.get("regionId") ?? ""),
                  contractorId: String(f.get("contractorId") ?? ""),
                  unitRate: String(f.get("unitRate") ?? ""),
                  effectiveFrom: String(f.get("effectiveFrom") ?? ""),
                }),
              () => {
                toast.success(t("labor.rateAdded"));
                form.reset();
                onSaved();
              },
              { inline: true },
            );
          }}
        >
          <Field id="l-region" label={t("region")}>
            <NativeSelect id="l-region" name="regionId" defaultValue="">
              <option value="">{t("global")}</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="l-contractor" label={t("contractor")}>
            <NativeSelect id="l-contractor" name="contractorId" defaultValue="">
              <option value="">{t("noContractor")}</option>
              {contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="l-rate" label={t("items.unitRate")}>
            <Input id="l-rate" name="unitRate" inputMode="decimal" dir="ltr" className="text-start tabular" required />
          </Field>
          <Field id="l-from" label={t("effectiveFrom")}>
            <DateInput id="l-from" name="effectiveFrom" defaultValue={today()} required />
          </Field>
          <div className="sm:col-span-2">
            <InlineError error={error} />
          </div>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" loading={pending}>
              <Plus aria-hidden />
              {t("items.addLabor")}
            </Button>
          </div>
        </form>
      ) : null}
      <Table stack caption={t("items.laborRates")}>
        <THead>
          <tr>
            <Th>{t("region")}</Th>
            <Th>{t("contractor")}</Th>
            <Th numeric>{t("items.unitRate")}</Th>
            <Th>{t("effectiveFrom")}</Th>
          </tr>
        </THead>
        <TBody>
          {item.laborRates.map((r) => (
            <Tr key={r.id} className={r.id === item.cost?.laborRateId ? "bg-gold-50" : undefined}>
              <Td lead>{r.regionName ?? t("global")}</Td>
              <Td label={t("contractor")}>{r.contractorName ?? "—"}</Td>
              <Td numeric label={t("items.unitRate")}>
                <MoneyText value={r.unitRate} />
              </Td>
              <Td className="text-ink-500 tabular" label={t("effectiveFrom")}>
                <DateText value={r.effectiveFrom} />
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
    </SheetBody>
  );
}

function CostBreakdown({ cost }: { cost: CostDto | null }) {
  const t = useTranslations("catalog");
  if (!cost) return null;
  return (
    <div className="space-y-3">
      <Table stack caption={t("items.costBreakdown")}>
        <THead>
          <tr>
            <Th>{t("materials.title")}</Th>
            <Th numeric>{t("items.qtyPerUnit")}</Th>
            <Th numeric>{t("items.waste")}</Th>
            <Th numeric>{t("price")}</Th>
          </tr>
        </THead>
        <TBody>
          {cost.components.map((c) => (
            <Tr key={c.materialId} className={c.isOptional ? "text-ink-500" : undefined}>
              <Td lead>
                {c.nameAr}
                {c.isOptional ? <span className="ms-2 text-xs">({t("items.optional")})</span> : null}
              </Td>
              <Td numeric label={t("items.qtyPerUnit")}>
                {c.qtyPerUnit}
              </Td>
              <Td numeric label={t("items.waste")}>
                {c.wastePct}%
              </Td>
              <Td numeric label={t("price")}>
                {c.unitPrice ? (
                  <MoneyText value={c.unitPrice} />
                ) : (
                  <StatusChip tone="danger">{t("materials.noPrice")}</StatusChip>
                )}
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      <dl className="grid grid-cols-1 gap-3 rounded-panel bg-surface-2 p-4 text-sm ring-1 ring-ink-200 sm:grid-cols-3">
        <div>
          <dt className="text-ink-500">{t("items.materials")}</dt>
          <dd className="font-medium">
            <MoneyText value={cost.materialUnitCost} />
          </dd>
        </div>
        <div>
          <dt className="text-ink-500">{t("items.labor")}</dt>
          <dd className="font-medium">
            <MoneyText value={cost.laborUnitCost} />
          </dd>
        </div>
        <div>
          <dt className="text-ink-500">{t("items.unitCost")}</dt>
          <dd className="font-display text-lg text-ink-900">
            <MoneyText value={cost.unitCost} />
          </dd>
        </div>
      </dl>
      <CostFlags cost={cost} />
      <p className="text-xs text-ink-500">
        <Link href="/catalog/materials" className="underline">
          {t("tabs.materials")}
        </Link>
      </p>
    </div>
  );
}
