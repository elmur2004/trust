"use client";
import { Percent, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { SelectionBar } from "@/components/trust/selection-bar";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter, FilterBar, ListEmpty, useUrlParams } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import {
  addLaborRateAction,
  bulkAdjustLaborAction,
  getItemAction,
  laborItemIdsAction,
  previewBulkLaborAction,
} from "../actions";
import type { ItemDetail } from "../repo";
import { LaborPanel } from "./labor-panel";
import { Scheduled, useLaterPrices, type OfferLater } from "./later-prices";
import { BulkDialog } from "./materials-screen";

type Row = {
  id: string;
  code: string | null;
  nameAr: string;
  unitName: string;
  defaults: Record<string, string>;
  scheduled: Record<string, { rate: string; effectiveFrom: string } | undefined>;
  overrides: number;
};
type L = { id: string; nameAr: string };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

export function LaborScreen({
  rows,
  total,
  page,
  pageSize,
  regions,
  categories,
  canEdit,
}: {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  regions: L[];
  categories: L[];
  canEdit: boolean;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const [cell, setCell] = useState<{ item: Row; regionId: string } | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);
  const [overrides, setOverrides] = useState<Row | null>(null);
  const { sp } = useUrlParams();
  const { run, pending } = useActionRunner();
  const [offerLater, laterDialog] = useLaterPrices("rate");
  const toggleAll = (on: boolean) => {
    const n = new Set(sel);
    for (const r of rows) {
      if (on) n.add(r.id);
      else n.delete(r.id);
    }
    setSel(n);
  };
  const cols = [{ id: "", nameAr: t("global") }, ...regions];

  return (
    <>
      <p className="mb-4 text-sm text-ink-500">{t("labor.subtitle")}</p>
      <FilterBar search={<SearchBox placeholder={t("items.searchPlaceholder")} />}>
        <SelectFilter
          param="categoryId"
          label={t("category")}
          allLabel={t("items.allCategories")}
          options={categories.map((c) => ({ value: c.id, label: c.nameAr }))}
        />
      </FilterBar>
      <p className="mb-3 text-sm text-ink-500">{t("labor.count", { n: total })}</p>
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("labor.empty")} />
          </ListEmpty>
        ) : (
          <Table caption={t("labor.title")}>
            <THead>
              <tr>
                {canEdit ? (
                  <Th className="w-10">
                    <label className="-m-2 grid size-9 cursor-pointer place-items-center pointer-coarse:size-11">
                      <Checkbox
                        aria-label={tc("selectAll")}
                        checked={rows.every((r) => sel.has(r.id))}
                        onChange={(e) => toggleAll(e.target.checked)}
                      />
                    </label>
                  </Th>
                ) : null}
                <Th pin>{t("items.title")}</Th>
                {cols.map((c) => (
                  <Th key={c.id || "g"} numeric>
                    {c.nameAr}
                  </Th>
                ))}
                <Th numeric>{t("labor.overrides")}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  {canEdit ? (
                    <Td>
                      <label className="-m-2 grid size-9 cursor-pointer place-items-center pointer-coarse:size-11">
                        <Checkbox
                          aria-label={r.nameAr}
                          checked={sel.has(r.id)}
                          onChange={(e) => {
                            const n = new Set(sel);
                            if (e.target.checked) n.add(r.id);
                            else n.delete(r.id);
                            setSel(n);
                          }}
                        />
                      </label>
                    </Td>
                  ) : null}
                  <Td pin className="min-w-44">
                    <span className="font-medium text-ink-900">{r.nameAr}</span>
                    <span className="block text-xs text-ink-500">
                      {r.code ? <bdi dir="ltr">{r.code}</bdi> : null} {r.unitName}
                    </span>
                  </Td>
                  {cols.map((c) => {
                    const v = r.defaults[c.id];
                    const next = r.scheduled[c.id];
                    return (
                      <Td key={c.id || "g"} numeric>
                        {canEdit ? (
                          <button
                            type="button"
                            className="-mx-2 min-w-10 rounded-lg px-2 py-1 hover:bg-gold-50 focus-visible:outline-2 focus-visible:outline-gold-500 ltr:text-end rtl:text-start pointer-coarse:min-h-11"
                            aria-label={`${t("labor.setRate")} — ${r.nameAr} — ${c.nameAr}`}
                            onClick={() => setCell({ item: r, regionId: c.id })}
                          >
                            {v ? <MoneyText value={v} currency={false} /> : <span className="text-ink-500">+</span>}
                          </button>
                        ) : v ? (
                          <MoneyText value={v} currency={false} />
                        ) : (
                          <span className="text-ink-500">—</span>
                        )}
                        {next ? <Scheduled from={next.effectiveFrom} value={next.rate} /> : null}
                      </Td>
                    );
                  })}
                  <Td numeric>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`${t("labor.openOverrides")} — ${r.nameAr}`}
                      onClick={() => setOverrides(r)}
                    >
                      <Users aria-hidden />
                      <span className="tabular">{r.overrides}</span>
                    </Button>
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
                () =>
                  laborItemIdsAction({
                    q: sp.get("q") ?? undefined,
                    categoryId: sp.get("categoryId") ?? undefined,
                  }),
                (ids) => setSel(new Set(ids)),
              )
            }
          >
            {t("labor.selectMatching", { n: total })}
          </Button>
        ) : null}
        <Button variant="gold" onClick={() => setBulk(true)}>
          <Percent aria-hidden />
          {t("labor.bulk")}
        </Button>
      </SelectionBar>

      <Dialog open={cell !== null} onOpenChange={(o) => !o && setCell(null)}>
        {cell ? (
          <RateDialog
            item={cell.item}
            regionId={cell.regionId}
            regionName={cols.find((c) => c.id === cell.regionId)!.nameAr}
            onLater={offerLater}
            onDone={() => setCell(null)}
          />
        ) : null}
      </Dialog>
      <Dialog open={bulk} onOpenChange={setBulk}>
        {bulk ? (
          <BulkDialog
            count={sel.size}
            title={t("labor.bulkTitle", { n: sel.size })}
            hint={t("labor.bulkHint")}
            regions={regions}
            preview={(v) =>
              previewBulkLaborAction({ itemIds: [...sel], effectiveFrom: v.effectiveFrom, regionId: v.regionId })
            }
            onSubmit={(v) =>
              bulkAdjustLaborAction({
                clientMutationId: v.clientMutationId,
                itemIds: [...sel],
                pct: v.pct,
                effectiveFrom: v.effectiveFrom,
                regionId: v.regionId,
                includeLater: v.includeLater,
              })
            }
            onDone={() => {
              setBulk(false);
              setSel(new Set());
            }}
          />
        ) : null}
      </Dialog>
      <Sheet open={overrides !== null} onOpenChange={(o) => !o && setOverrides(null)}>
        {overrides ? <OverridesSheet key={overrides.id} item={overrides} regions={regions} canEdit={canEdit} /> : null}
      </Sheet>
      {laterDialog}
    </>
  );
}

/** Contractor × region rates of one item, with their history and a form to add one. */
function OverridesSheet({ item, regions, canEdit }: { item: Row; regions: L[]; canEdit: boolean }) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const { run } = useActionRunner();
  const load = useCallback(() => run(() => getItemAction({ id: item.id }), setDetail), [run, item.id]);
  useEffect(() => load(), [load]);
  return (
    <SheetContent closeLabel={tc("close")} wide>
      <SheetHeader>
        <SheetTitle>
          {t("labor.contractorRates")} — {item.nameAr}
        </SheetTitle>
      </SheetHeader>
      {detail ? (
        <LaborPanel item={detail} regions={regions} canEdit={canEdit} onSaved={load} contractorOnly />
      ) : (
        <SheetBody>
          <Skeleton className="h-40" />
        </SheetBody>
      )}
    </SheetContent>
  );
}

function RateDialog({
  item,
  regionId,
  regionName,
  onLater,
  onDone,
}: {
  item: Row;
  regionId: string;
  regionName: string;
  onLater: OfferLater;
  onDone: () => void;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("labor.setRate")}</DialogTitle>
      <DialogDescription>
        {item.nameAr} — {regionName}
      </DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          run(
            () =>
              addLaborRateAction({
                itemId: item.id,
                regionId,
                unitRate: String(f.get("unitRate") ?? ""),
                effectiveFrom: String(f.get("effectiveFrom") ?? ""),
              }),
            (r) => {
              toast.success(t("labor.rateAdded"));
              onDone();
              onLater(r.id, r.unitRate, r.later);
            },
            { inline: true },
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="r-rate" label={`${t("items.unitRate")} / ${item.unitName}`}>
            <Input
              id="r-rate"
              name="unitRate"
              inputMode="decimal"
              dir="ltr"
              className="text-start tabular"
              defaultValue={item.defaults[regionId] ?? ""}
              required
              autoFocus
            />
          </Field>
          <Field id="r-from" label={t("effectiveFrom")}>
            <DateInput id="r-from" name="effectiveFrom" defaultValue={today()} required />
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
