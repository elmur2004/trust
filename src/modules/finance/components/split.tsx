"use client";
/**
 * Which invoices a payment (or a credit) pays: the server's own order filled in, editable per invoice; what is left
 * stays as the client's credit. Nothing is sent as a split until the accountant changes a figure or saves the preview.
 */
import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeNumberInput } from "@/lib/digits";
import { allocateInOrder, D, moneyDiff, sum } from "@/lib/money";

export interface OpenInvoice {
  id: string;
  number: string | null;
  project: string | null;
  dueDate: string | null;
  open: string;
  locked: boolean;
}

/** A typed amount as a 2-dp decimal string, or null while it is not one. */
export const amountOf = (text: string) => {
  const s = normalizeNumberInput(text);
  return /^\d{1,12}(\.\d{1,2})?$/.test(s) ? s : null;
};

export function splitOf(total: string, invoices: OpenInvoice[], typed: Record<string, string> | null) {
  const value = amountOf(total) ?? "0";
  const auto = new Map(allocateInOrder(value, invoices).allocations.map((a) => [a.invoiceId, a.amount.toFixed(2)]));
  const rows = invoices.map((i) => ({ invoice: i, text: typed ? (typed[i.id] ?? "") : (auto.get(i.id) ?? "") }));
  const used = sum(rows.map((r) => amountOf(r.text) ?? "0"));
  const over = rows.some((r) => {
    const a = amountOf(r.text);
    return (r.text.trim() !== "" && a === null) || (a !== null && D(a).gt(D(r.invoice.open)));
  });
  return {
    rows,
    left: moneyDiff(value, used).toFixed(2),
    valid: !over && !moneyDiff(value, used).isNegative(),
    /** What the server is asked to do: exactly what is on screen. */
    allocations: rows.flatMap((r) => {
      const a = amountOf(r.text);
      return a && D(a).gt(0) ? [{ invoiceId: r.invoice.id, amount: a }] : [];
    }),
  };
}

export function SplitEditor({
  total,
  invoices,
  typed,
  onChange,
}: {
  total: string;
  invoices: OpenInvoice[];
  typed: Record<string, string> | null;
  onChange: (typed: Record<string, string> | null) => void;
}) {
  const t = useTranslations("payments");
  const split = splitOf(total, invoices, typed);
  if (invoices.length === 0) return <p className="text-sm text-ink-700">{t("noOpenInvoice")}</p>;
  const current = () => Object.fromEntries(split.rows.map((r) => [r.invoice.id, r.text]));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-ink-700">{t("split")}</legend>
      <ul className="divide-y divide-ink-100">
        {split.rows.map(({ invoice, text }) => (
          <li key={invoice.id} className="flex flex-wrap items-center gap-3 py-2">
            <label htmlFor={`split-${invoice.id}`} className="min-w-0 flex-1 text-sm">
              <bdi dir="ltr" className="font-medium text-ink-900">
                {invoice.number}
              </bdi>
              <span className="block text-xs text-ink-500">
                {t("openOnInvoice")} <MoneyText value={invoice.open} />
                {invoice.dueDate ? (
                  <>
                    {" · "}
                    <DateText value={invoice.dueDate} />
                  </>
                ) : null}
                {invoice.project ? ` · ${invoice.project}` : ""}
                {invoice.locked ? ` · ${t("lockInvoice")}` : ""}
              </span>
            </label>
            <Input
              id={`split-${invoice.id}`}
              inputMode="decimal"
              dir="ltr"
              className="w-32"
              value={text}
              aria-invalid={amountOf(text) !== null && D(amountOf(text)!).gt(D(invoice.open))}
              onChange={(e) => onChange({ ...current(), [invoice.id]: e.target.value })}
            />
          </li>
        ))}
      </ul>
      <p className={`text-sm ${split.valid ? "text-ink-700" : "text-danger-600"}`} role="status">
        {split.valid ? (
          <>
            {t("leftAsCredit")} <MoneyText value={split.left} tone="inherit" />
          </>
        ) : (
          t("splitInvalid")
        )}
      </p>
      {typed ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {t("splitAuto")}
        </Button>
      ) : null}
    </fieldset>
  );
}
