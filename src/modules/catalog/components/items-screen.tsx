"use client";
import { AlertTriangle, Archive, ArchiveRestore, Download, Percent, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter, useUrlParams, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { cn } from "@/lib/utils";
import { MEASURES, ROOM_KINDS, type Measure, type RoomKind } from "@/modules/estimates/takeoff";
import {
  getItemAction,
  saveItemAction,
  searchMaterialsAction,
  setActiveAction,
  setItemComponentsAction,
} from "../actions";
import type { CostDto } from "../dto";
import type { CategoryNode, ItemDetail, ItemRow } from "../repo";
import { ContractorSelect } from "./contractor-select";
import { FixedBulkDialog } from "./fixed-bulk-dialog";
import { LaborPanel } from "./labor-panel";
import { RelatedEditor } from "./related-editor";

type Lookup = { id: string; nameAr: string };
interface Props {
  page: { rows: ItemRow[]; total: number; pageSize: number };
  filter: { categoryId: string | null; regionId: string | null; page: number };
  categories: CategoryNode[];
  /** Archived ones too: an item that already has one keeps it (and can be filtered by it). */
  suppliers: { id: string; name: string; isActive: boolean }[];
  units: { id: string; nameAr: string; code: string; isActive: boolean }[];
  regions: Lookup[];
  canEdit: boolean;
}

/** What a select offers: the active rows, plus the archived one the record already has. */
const offered = <T extends { id: string; isActive: boolean }>(rows: T[], current: string | null | undefined) =>
  rows.filter((r) => r.isActive || r.id === current);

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
  const [fixedBulk, setFixedBulk] = useState(false);
  const categories = p.categories.filter((c) => c.isActive);
  const tops = categories.filter((c) => !c.parentId);
  const missingOn = sp.get("missing") === "true";
  const archivedName = (name: string, active: boolean) => (active ? name : `${name} (${tc("archived")})`);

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
                  {categories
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
            <>
              <Button asChild variant="secondary" size="icon">
                <a
                  href="/api/catalog/export?kind=items"
                  download
                  aria-label={t("items.export")}
                  title={t("items.export")}
                >
                  <Download aria-hidden />
                </a>
              </Button>
              {p.canEdit ? (
                <Button onClick={() => setOpen({ id: null })}>
                  <Plus aria-hidden />
                  {t("items.new")}
                </Button>
              ) : null}
            </>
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
              ...categories
                .filter((c) => c.parentId === top.id)
                .map((c) => ({ value: c.id, label: `${top.nameAr} — ${c.nameAr}` })),
            ])}
          />
          <SelectFilter
            param="supplierId"
            label={t("supplier")}
            allLabel={t("items.allSuppliers")}
            options={p.suppliers.map((s) => ({ value: s.id, label: archivedName(s.name, s.isActive) }))}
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
          <label className="flex items-center gap-2 text-sm text-ink-700 pointer-coarse:min-h-11">
            <Checkbox
              checked={sp.get("archived") === "true"}
              onChange={(e) => set({ archived: e.target.checked ? "true" : null })}
            />
            {tc("showArchived")}
          </label>
          {p.canEdit ? (
            <Button variant="ghost" onClick={() => setFixedBulk(true)}>
              <Percent aria-hidden />
              {t("items.fixedBulk.button")}
            </Button>
          ) : null}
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
                    className={cn("cursor-pointer", !r.isActive && "opacity-60")}
                    onClick={() => setOpen({ id: r.id })}
                    data-testid={`item-row-${r.code ?? r.id}`}
                  >
                    <Td className="min-w-56" lead>
                      <button type="button" className="text-start font-medium text-ink-900 hover:underline">
                        {r.nameAr}
                      </button>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-500">
                        {r.code ? <bdi dir="ltr">{r.code}</bdi> : null}
                        {!r.isActive ? <StatusChip>{tc("archived")}</StatusChip> : null}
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
      <Dialog open={fixedBulk} onOpenChange={setFixedBulk}>
        {fixedBulk ? (
          <FixedBulkDialog
            filter={{
              q: sp.get("q") ?? undefined,
              categoryId: p.filter.categoryId ?? undefined,
              supplierId: sp.get("supplierId") ?? undefined,
            }}
            onDone={() => setFixedBulk(false)}
          />
        ) : null}
      </Dialog>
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
  // bumped when the user asks for the current values after a refused save: the form starts over from them
  const [formVersion, setFormVersion] = useState(0);
  const [preview, setPreview] = useState<{ regionId: string; contractorId: string }>({
    regionId: p.filter.regionId ?? "",
    contractorId: "",
  });
  const { run } = useActionRunner();
  // every reload (after a save, too) is costed for the region and contractor the selects show
  const previewRef = useRef(preview);

  const load = useCallback(
    (itemId: string, then?: () => void) =>
      run(
        () =>
          getItemAction({
            id: itemId,
            regionId: previewRef.current.regionId || null,
            contractorId: previewRef.current.contractorId || null,
          }),
        (d) => {
          setItem(d);
          then?.();
        },
      ),
    [run],
  );
  const showPreview = (pv: { regionId: string; contractorId: string }) => {
    previewRef.current = pv;
    setPreview(pv);
    if (item) load(item.id);
  };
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
                <TabsTrigger value="related">{t("items.related")}</TabsTrigger>
                <TabsTrigger value="cost">{t("items.costBreakdown")}</TabsTrigger>
              </>
            ) : null}
          </TabsList>
          <TabsContent value="details" className="flex min-h-0 flex-1 flex-col">
            <DetailsForm
              key={formVersion}
              item={item}
              {...p}
              onReload={() => item && load(item.id, () => setFormVersion((n) => n + 1))}
              onArchived={() => item && load(item.id)}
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
                <LaborPanel item={item} regions={p.regions} canEdit={p.canEdit} onSaved={() => load(item.id)} />
              </TabsContent>
              <TabsContent value="related" className="flex min-h-0 flex-1 flex-col">
                <RelatedEditor item={item} canEdit={p.canEdit} onSaved={() => load(item.id)} />
              </TabsContent>
              <TabsContent value="cost" className="flex min-h-0 flex-1 flex-col">
                <SheetBody>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field id="pv-region" label={t("items.previewRegion")}>
                      <NativeSelect
                        id="pv-region"
                        value={preview.regionId}
                        onChange={(e) => showPreview({ ...preview, regionId: e.target.value })}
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
                      <ContractorSelect
                        id="pv-contractor"
                        itemId={item.id}
                        regionId={preview.regionId || null}
                        refreshKey={item.laborRates.length}
                        emptyLabel={t("noContractor")}
                        value={preview.contractorId}
                        onChange={(e) => showPreview({ ...preview, contractorId: e.target.value })}
                      />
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

function DetailsForm({
  item,
  onSaved,
  onArchived,
  onReload,
  ...p
}: Props & {
  item: ItemDetail | null;
  onSaved: (id: string) => void;
  onArchived: () => void;
  onReload: () => void;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const archive = useActionRunner();
  // the revision these fields were filled from: a price changed since then refuses the save
  const [revision, setRevision] = useState(item?.revision);
  const [stale, setStale] = useState(false);
  const [mode, setMode] = useState<"BOM_PLUS_LABOR" | "FIXED">(item?.pricingMode ?? "BOM_PLUS_LABOR");
  const tk = useTranslations("estimates.takeoff");
  const [measure, setMeasure] = useState<Measure | null>(item?.takeoff.measure ?? null);
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const s = (k: string) => String(f.get(k) ?? "");
        run(
          async () => {
            const r = await saveItemAction({
              id: item?.id,
              revision,
              code: s("code"),
              nameAr: s("nameAr"),
              nameEn: s("nameEn"),
              descriptionAr: s("descriptionAr"),
              descriptionEn: s("descriptionEn"),
              clientLabelAr: s("clientLabelAr"),
              categoryId: s("categoryId"),
              unitId: s("unitId"),
              supplierId: s("supplierId"),
              pricingMode: mode,
              fixedUnitPrice: mode === "FIXED" ? s("fixedUnitPrice") : "",
              takeoff: {
                measure,
                rooms: f.getAll("takeoffRooms") as RoomKind[],
                factor: normalizeNumberInput(s("takeoffFactor")) || "1",
              },
            });
            setStale(!r.ok && r.code === "STALE");
            return r;
          },
          (r) => {
            setRevision(r.revision);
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
                  .filter((c) => c.isActive || c.id === item?.categoryId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? `— ${c.nameAr}` : c.nameAr}
                      {c.isActive ? "" : ` (${tc("archived")})`}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field id="i-unit" label={t("unit")}>
              <NativeSelect id="i-unit" name="unitId" defaultValue={item?.unitId ?? ""} required>
                <option value="" disabled>
                  {t("unit")}
                </option>
                {offered(p.units, item?.unitId).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                    {u.isActive ? "" : ` (${tc("archived")})`}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="i-supplier" label={t("supplier")}>
              <NativeSelect id="i-supplier" name="supplierId" defaultValue={item?.supplierId ?? ""}>
                <option value="">{t("noSupplier")}</option>
                {offered(p.suppliers, item?.supplierId).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.isActive ? "" : ` (${tc("archived")})`}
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
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="i-measure" label={t("items.takeoff")} hint={t("items.takeoffHint")}>
              <NativeSelect
                id="i-measure"
                value={measure ?? ""}
                onChange={(e) => setMeasure((e.target.value || null) as Measure | null)}
              >
                <option value="">{tk("notLinked")}</option>
                {MEASURES.map((m) => (
                  <option key={m} value={m}>
                    {tk(`measures.${m}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {measure ? (
              <Field id="i-factor" label={t("items.takeoffFactor")} hint={tk("factorHint")}>
                <Input
                  id="i-factor"
                  name="takeoffFactor"
                  inputMode="decimal"
                  dir="ltr"
                  className="text-start tabular"
                  defaultValue={item?.takeoff.factor ?? "1"}
                />
              </Field>
            ) : null}
          </div>
          {measure && measure !== "UNIT_AREA" ? (
            <fieldset>
              <legend className="text-sm font-medium text-ink-900">{t("items.takeoffRooms")}</legend>
              <div className="mt-1 flex flex-wrap gap-x-5">
                {ROOM_KINDS.map((k) => (
                  <label key={k} className="flex min-h-11 items-center gap-2 text-sm text-ink-700">
                    <Checkbox name="takeoffRooms" value={k} defaultChecked={item?.takeoff.rooms.includes(k)} />
                    {tk(`kinds.${k}`)}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <Field id="i-client" label={t("items.clientLabel")} hint={t("items.clientLabelHint")}>
            <Input id="i-client" name="clientLabelAr" defaultValue={item?.clientLabelAr ?? ""} />
          </Field>
          <Field id="i-desc" label={t("items.description")} hint={t("items.descriptionHint")}>
            <Textarea id="i-desc" name="descriptionAr" defaultValue={item?.descriptionAr ?? ""} />
          </Field>
          <Field id="i-desc-en" label={t("items.descriptionEn")}>
            <Textarea
              id="i-desc-en"
              name="descriptionEn"
              defaultValue={item?.descriptionEn ?? ""}
              dir="ltr"
              className="text-start"
            />
          </Field>
        </fieldset>
        <InlineError error={error} />
        {stale ? (
          <Button type="button" variant="secondary" onClick={onReload}>
            {t("items.reload")}
          </Button>
        ) : null}
      </SheetBody>
      {p.canEdit ? (
        <SheetFooter>
          {item ? (
            <Button
              type="button"
              variant="ghost"
              className="me-auto"
              loading={archive.pending}
              onClick={() =>
                archive.run(
                  () => setActiveAction({ kind: "item", id: item.id, active: !item.isActive }),
                  () => {
                    toast.success(t(item.isActive ? "items.archived" : "items.restored"));
                    onArchived();
                  },
                )
              }
            >
              {item.isActive ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
              {item.isActive ? tc("archive") : tc("restore")}
            </Button>
          ) : null}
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
