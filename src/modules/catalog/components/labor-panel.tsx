"use client";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { SheetBody } from "@/components/ui/sheet";
import { useActionRunner } from "@/lib/actions/use-action";
import { addLaborRateAction } from "../actions";
import type { ItemDetail } from "../repo";
import { ContractorSelect } from "./contractor-select";
import { useLaterPrices } from "./later-prices";

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

/**
 * Labour rates of one item with their dated history, and the form that adds one. `contractorOnly` is the labour
 * matrix's sheet: contractor × region rates only.
 */
export function LaborPanel({
  item,
  regions,
  canEdit,
  onSaved,
  contractorOnly = false,
}: {
  item: ItemDetail;
  regions: { id: string; nameAr: string }[];
  canEdit: boolean;
  onSaved: () => void;
  contractorOnly?: boolean;
}) {
  const t = useTranslations("catalog");
  const { run, pending, error } = useActionRunner();
  const [regionId, setRegionId] = useState("");
  const [contractorId, setContractorId] = useState("");
  const [offerLater, laterDialog] = useLaterPrices("rate", onSaved);

  // newest first from the server; grouped by contractor and region for the matrix sheet
  const rates = contractorOnly
    ? item.laborRates
        .filter((r) => r.contractorId)
        .sort(
          (a, b) =>
            a.contractorName!.localeCompare(b.contractorName!, "ar") ||
            (a.regionName ?? "").localeCompare(b.regionName ?? "", "ar"),
        )
    : item.laborRates;
  const now = today();
  const current = new Map<string, string>();
  for (const r of rates) {
    const k = `${r.contractorId ?? ""}|${r.regionId ?? ""}`;
    if (r.effectiveFrom <= now && !current.has(k)) current.set(k, r.id);
  }
  const currentIds = new Set(current.values());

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
                  regionId,
                  contractorId,
                  unitRate: String(f.get("unitRate") ?? ""),
                  effectiveFrom: String(f.get("effectiveFrom") ?? ""),
                }),
              (r) => {
                toast.success(t("labor.rateAdded"));
                form.reset();
                onSaved();
                offerLater(r.id, r.unitRate, r.later);
              },
              { inline: true },
            );
          }}
        >
          <Field id="l-region" label={t("region")}>
            <NativeSelect id="l-region" value={regionId} onChange={(e) => setRegionId(e.target.value)}>
              <option value="">{t("global")}</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="l-contractor" label={t("contractor")}>
            <ContractorSelect
              id="l-contractor"
              itemId={item.id}
              regionId={regionId || null}
              refreshKey={item.laborRates.length}
              emptyLabel={t("noContractor")}
              value={contractorId}
              onChange={(e) => setContractorId(e.target.value)}
              required={contractorOnly}
            />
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
      {contractorOnly && rates.length === 0 ? (
        <p className="text-sm text-ink-500">{t("labor.noContractorRates")}</p>
      ) : (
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
            {rates.map((r) => (
              <Tr key={r.id} className={!contractorOnly && r.id === item.cost?.laborRateId ? "bg-gold-50" : undefined}>
                <Td lead>{r.regionName ?? t("global")}</Td>
                <Td label={t("contractor")}>{r.contractorName ?? "—"}</Td>
                <Td numeric label={t("items.unitRate")}>
                  <MoneyText value={r.unitRate} />
                </Td>
                <Td className="text-ink-500 tabular" label={t("effectiveFrom")}>
                  <DateText value={r.effectiveFrom} />
                  {r.effectiveFrom > now ? (
                    <StatusChip tone="warning" className="ms-2">
                      {t("later.chip")}
                    </StatusChip>
                  ) : null}
                  {contractorOnly && currentIds.has(r.id) ? (
                    <StatusChip tone="gold" className="ms-2">
                      {t("contractors.currentRate")}
                    </StatusChip>
                  ) : null}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {laterDialog}
    </SheetBody>
  );
}
