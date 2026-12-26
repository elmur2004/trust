"use client";
/** Prices and rates already dated for later: shown next to today's, and offered when a new value is added before them. */
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { MoneyText } from "@/components/trust/money-text";
import { useActionRunner } from "@/lib/actions/use-action";
import { formatEGP } from "@/lib/money";
import { dmy } from "@/lib/time";
import { applyPriceToLaterAction, applyRateToLaterAction } from "../actions";
import type { LaterPrice } from "../service";

/** "من 01/01/2027: 107.00" */
export function Scheduled({ from, value }: { from: string; value: string }) {
  const t = useTranslations("catalog.later");
  return (
    <span className="block text-xs whitespace-nowrap text-warning-700" data-testid="scheduled-price">
      {t("from", { date: dmy(from) })} <MoneyText value={value} currency={false} />
    </span>
  );
}

export type OfferLater = (rowId: string, value: string, later: LaterPrice[]) => void;

/**
 * After a price is saved: says which later dates still hold another value and offers to write the new one there too.
 * Render `dialog` once, in a component that stays mounted after the form that saved closes.
 */
export function useLaterPrices(kind: "price" | "rate", onApplied?: () => void): [OfferLater, React.ReactNode] {
  const t = useTranslations("catalog.later");
  const [ask, dialog] = useConfirm();
  const { run } = useActionRunner();
  const offer = useCallback<OfferLater>(
    (rowId, value, later) => {
      if (!later.length) return;
      const money = (v: string) => formatEGP(v, { withCurrency: false });
      const list = later.map((l) => `${t("from", { date: dmy(l.effectiveFrom) })} ${money(l.value)}`).join("، ");
      void ask({ title: t("title"), body: t("body", { list, value: money(value) }), action: t("apply") }).then((ok) => {
        if (!ok) return;
        const apply = kind === "price" ? applyPriceToLaterAction : applyRateToLaterAction;
        run(
          () => apply({ id: rowId }),
          () => {
            toast.success(t("applied"));
            onApplied?.();
          },
        );
      });
    },
    [ask, run, t, kind, onApplied],
  );
  return [offer, dialog];
}
