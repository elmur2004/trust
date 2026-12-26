"use client";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { addLaborRateAction, contractorRatesAction, searchItemsAction } from "../actions";
import type { contractorRates } from "../repo";
import { today } from "./labor-panel";
import { Scheduled, useLaterPrices, type OfferLater } from "./later-prices";

type Rates = Awaited<ReturnType<typeof contractorRates>>;
type Region = { id: string; nameAr: string };

/** A contractor's special rates from the contractors list: current rate per item × region, history, add. */
export function ContractorRates({
  contractorId,
  name,
  count,
  regions,
  canEdit,
}: {
  contractorId: string;
  name: string;
  /** Dated rows on file (shown on the button before the sheet loads). */
  count: number;
  regions: Region[];
  canEdit: boolean;
}) {
  const t = useTranslations("catalog.contractors");
  const tc = useTranslations("common");
  const [rates, setRates] = useState<Rates | null>(null);
  const { run } = useActionRunner();
  const load = () => run(() => contractorRatesAction({ contractorId }), setRates);
  const [offerLater, laterDialog] = useLaterPrices("rate", load);
  return (
    <Sheet onOpenChange={(o) => o && load()}>
      <SheetTrigger asChild>
        <Button variant="tonal" size="sm" aria-label={`${t("openRates")} — ${name}`}>
          {count ? t("ratesCount", { n: count }) : t("openRates")}
        </Button>
      </SheetTrigger>
      <SheetContent closeLabel={tc("close")} wide>
        <SheetHeader>
          <SheetTitle>{t("ratesTitle", { name })}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {canEdit ? (
            <AddRate contractorId={contractorId} regions={regions} onSaved={load} onLater={offerLater} />
          ) : null}
          {rates === null ? (
            <Skeleton className="h-24" />
          ) : rates.length === 0 ? (
            <p className="text-sm text-ink-500">{t("noRates")}</p>
          ) : (
            <ul className="space-y-3">
              {rates.map((r) => (
                <li
                  key={`${r.itemId}|${r.regionId ?? ""}`}
                  className="rounded-panel p-3 ring-1 ring-ink-200"
                  data-testid="contractor-rate"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium text-ink-900">
                      {r.itemName}
                      {!r.itemActive ? <StatusChip className="ms-2">{tc("archived")}</StatusChip> : null}
                      <span className="block text-xs font-normal text-ink-500">
                        {r.regionName ?? <GlobalName />} · {r.unitName}
                      </span>
                    </p>
                    <div className="text-end font-medium text-ink-900">
                      {r.rate ? <MoneyText value={r.rate} /> : "—"}
                      {r.next ? <Scheduled from={r.next.effectiveFrom} value={r.next.rate} /> : null}
                    </div>
                  </div>
                  <details className="mt-1 text-sm text-ink-500">
                    <summary className="cursor-pointer pointer-coarse:min-h-11">{tc("history")}</summary>
                    <ul className="mt-1 space-y-1">
                      {r.history.map((h, i) => (
                        <li key={i} className="flex justify-between gap-3">
                          <DateText value={h.effectiveFrom} />
                          <MoneyText value={h.rate} />
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </SheetBody>
        {laterDialog}
      </SheetContent>
    </Sheet>
  );
}

function GlobalName() {
  return useTranslations("catalog")("global");
}

function AddRate({
  contractorId,
  regions,
  onSaved,
  onLater,
}: {
  contractorId: string;
  regions: Region[];
  onSaved: () => void;
  onLater: OfferLater;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [item, setItem] = useState<ComboOption | null>(null);
  const search = useCallback(async (q: string): Promise<ComboOption[]> => {
    const r = await searchItemsAction({ q, limit: 20 });
    // a fixed-price item has no labour
    return r.ok ? r.data.filter((i) => i.pricingMode !== "FIXED") : [];
  }, []);
  return (
    <form
      className="grid gap-3 rounded-panel bg-surface-2 p-4 ring-1 ring-ink-200 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        run(
          () =>
            addLaborRateAction({
              itemId: item?.id ?? "",
              contractorId,
              regionId: String(f.get("regionId") ?? ""),
              unitRate: String(f.get("unitRate") ?? ""),
              effectiveFrom: String(f.get("effectiveFrom") ?? ""),
            }),
          (r) => {
            toast.success(t("labor.rateAdded"));
            form.reset();
            setItem(null);
            onSaved();
            onLater(r.id, r.unitRate, r.later);
          },
          { inline: true },
        );
      }}
    >
      <Field id="cr-item" label={t("contractors.item")} className="sm:col-span-2">
        <Combobox<ComboOption>
          id="cr-item"
          value={item}
          onChange={setItem}
          search={search}
          placeholder={t("contractors.pickItem")}
          emptyText={tc("noResults")}
          loadingText={tc("searching")}
          clearLabel={tc("clear")}
        />
      </Field>
      <Field id="cr-region" label={t("region")}>
        <NativeSelect id="cr-region" name="regionId" defaultValue="">
          <option value="">{t("global")}</option>
          {regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.nameAr}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="cr-rate" label={t("items.unitRate")}>
        <Input id="cr-rate" name="unitRate" inputMode="decimal" dir="ltr" className="text-start tabular" required />
      </Field>
      <Field id="cr-from" label={t("effectiveFrom")}>
        <DateInput id="cr-from" name="effectiveFrom" defaultValue={today()} required />
      </Field>
      <div className="flex items-end justify-end">
        <Button type="submit" loading={pending} disabled={!item}>
          <Plus aria-hidden />
          {t("contractors.addRate")}
        </Button>
      </div>
      <div className="sm:col-span-2">
        <InlineError error={error} />
      </div>
    </form>
  );
}
