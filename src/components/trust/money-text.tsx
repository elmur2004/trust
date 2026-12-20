import { formatEGP, formatQty, isNegativeMoney, type Decimal } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Money arrives as a Decimal or a decimal string from DTOs — never a JS number (CLAUDE.md "Money"). */
type DecimalValue = string | Decimal;

const CURRENCY = "ج.م";

/**
 * "125,000.00 ج.م" with tabular digits: the figure first in reading order, so the currency is on its left in Arabic and
 * on its right in English, the same as amounts inside sentences. The figure carries the weight; the currency is set smaller beside it and the
 * two never separate at a line break. Negatives are in danger colour *and* with a minus sign.
 */
export function MoneyText({
  value,
  className,
  currency = true,
  tone = "auto",
}: {
  value: DecimalValue;
  className?: string;
  currency?: boolean;
  /** "inherit" keeps the surrounding text colour for negatives (e.g. on the gold hero card, where red fails contrast). */
  tone?: "auto" | "inherit";
}) {
  const negative = tone === "auto" && isNegativeMoney(value);
  return (
    <span className={cn("inline-block whitespace-nowrap tabular", negative && "text-danger-600", className)}>
      <bdi dir="ltr">{formatEGP(value, { withCurrency: false })}</bdi>
      {currency ? (
        <>
          {"\u00a0"}
          <span className="text-[0.75em] font-normal">{CURRENCY}</span>
        </>
      ) : null}
    </span>
  );
}

export function QtyText({ value, unit, className }: { value: DecimalValue; unit?: string; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap tabular", className)}>
      <span dir="ltr">{formatQty(value)}</span>
      {unit ? <span className="ms-1 text-ink-500">{unit}</span> : null}
    </span>
  );
}
