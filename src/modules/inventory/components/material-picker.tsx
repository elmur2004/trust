"use client";
/** A searchable material picker for the office dialogs. `search` must keep its identity between renders. */
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { Combobox } from "@/components/ui/combobox";
import { formatQty } from "@/lib/money";
import type { MaterialOption } from "../repo";

type Option = MaterialOption & { label: string; hint?: string };

export function MaterialPicker({
  id,
  search,
  value,
  onChange,
  showOnHand,
}: {
  id: string;
  search: (q: string) => Promise<MaterialOption[]>;
  value: MaterialOption | null;
  onChange: (m: MaterialOption | null) => void;
  /** Each option says how much the store holds (transfers). */
  showOnHand?: boolean;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const find = useCallback(
    async (q: string): Promise<Option[]> =>
      (await search(q)).map((m) => ({
        ...m,
        label: m.name,
        hint: showOnHand
          ? t("available", { qty: formatQty(m.onHand), unit: m.units[0]?.name ?? "" })
          : m.inPlan
            ? t("planMaterials")
            : undefined,
      })),
    [search, showOnHand, t],
  );
  return (
    <Combobox<Option>
      id={id}
      aria-label={t("material")}
      value={value ? { ...value, label: value.name } : null}
      onChange={onChange}
      search={find}
      placeholder={t("searchMaterial")}
      emptyText={tc("noResults")}
      loadingText={tc("searching")}
      clearLabel={tc("clear")}
    />
  );
}
