import { formatEGP, formatQty, isNegativeMoney, type Decimal } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Money arrives as a Decimal or a decimal string from DTOs — never a JS number (CLAUDE.md "Money"). */
type DecimalValue = string | Decimal;

/** "125,000.00 ج.م" with tabular digits; negatives in danger colour *and* with a minus sign. */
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
    <span className={cn("tabular", negative && "text-danger-600", className)} dir="ltr">
      {formatEGP(value, { withCurrency: currency })}
    </span>
  );
}

export function QtyText({ value, unit, className }: { value: DecimalValue; unit?: string; className?: string }) {
  return (
    <span className={cn("tabular", className)}>
      <span dir="ltr">{formatQty(value)}</span>
      {unit ? <span className="ms-1 text-ink-500">{unit}</span> : null}
    </span>
  );
}
