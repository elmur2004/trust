"use client";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ComponentProps } from "react";
import { NativeSelect } from "@/components/ui/input";
import { formatEGP } from "@/lib/money";
import { contractorsForAction } from "../actions";

type Option = { id: string; name: string; hasRate: boolean; rate: string | null };

/**
 * Contractor picker for an item in a region: the ones with their own rate first (with the rate), then the others.
 * `refreshKey` reloads it after a rate was added. With `fallback` (a grid has one picker per row) it shows those names
 * and loads the ranked list only when the person reaches for it. `children` = an extra option, such as the archived
 * contractor a line still has.
 */
export function ContractorSelect({
  itemId,
  regionId,
  refreshKey,
  emptyLabel,
  fallback,
  children,
  ...props
}: ComponentProps<typeof NativeSelect> & {
  itemId: string;
  regionId: string | null;
  refreshKey?: unknown;
  emptyLabel: string;
  fallback?: { id: string; name: string }[];
}) {
  const t = useTranslations("catalog.picker");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [wanted, setWanted] = useState(!fallback);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void contractorsForAction({ itemId, regionId }).then((r) => {
      if (live && r.ok) setOptions(r.data);
    });
    return () => {
      live = false;
    };
  }, [itemId, regionId, refreshKey, wanted]);
  const withRate = options?.filter((o) => o.hasRate) ?? [];
  const others = options?.filter((o) => !o.hasRate) ?? [];
  const plain = (c: { id: string; name: string }) => (
    <option key={c.id} value={c.id}>
      {c.name}
    </option>
  );
  return (
    <NativeSelect {...props} onPointerEnter={() => setWanted(true)} onFocus={() => setWanted(true)}>
      <option value="">{emptyLabel}</option>
      {children}
      {options ? null : fallback?.map(plain)}
      {withRate.length ? (
        <optgroup label={t("withRate")}>
          {withRate.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} — {formatEGP(c.rate!, { withCurrency: false })}
            </option>
          ))}
        </optgroup>
      ) : null}
      {others.length ? <optgroup label={t("others")}>{others.map(plain)}</optgroup> : null}
    </NativeSelect>
  );
}
