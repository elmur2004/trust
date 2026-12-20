import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { TableScroller } from "./table-scroller";

/**
 * Data table primitives: soft header row that sticks under the top bar, dense rows, RTL-aware.
 *
 * Narrow containers (phones, side panels) choose one of two behaviours:
 * - `stack`: each row becomes a small card. Give every `Td` the `label` of its column and mark the identifying cell
 *   with `lead`. Use it for lists people open or act on.
 * - default: the table scrolls inside its card; `pin` on the naming cell keeps it in view. Use it for price matrices
 *   and other tables where people compare down a column.
 */
export function Table({
  className,
  caption,
  stack,
  children,
  ...props
}: ComponentProps<"table"> & { caption?: string; stack?: boolean }) {
  return (
    <TableScroller label={caption}>
      {/* explicit roles: the stacked layout changes `display`, which would drop the native table semantics */}
      <table role="table" className={cn("w-full text-sm", stack && "table-stack", className)} {...props}>
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    </TableScroller>
  );
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead role="rowgroup" className={cn("table-head bg-ink-100 text-ink-500", className)} {...props} />;
}

export function TBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody role="rowgroup" className={cn("divide-y divide-ink-200", className)} {...props} />;
}

/** Numbers keep their digits left→right in both languages, so numeric columns share one right edge and the decimals line up. */
const NUMERIC = "ltr:text-end rtl:text-start";

export function Th({ className, numeric, pin, ...props }: ComponentProps<"th"> & { numeric?: boolean; pin?: boolean }) {
  return (
    <th
      scope="col"
      role="columnheader"
      data-pin={pin || undefined}
      className={cn("px-4 py-3 font-medium whitespace-nowrap", numeric ? NUMERIC : "text-start", className)}
      {...props}
    />
  );
}

export function Td({
  className,
  numeric,
  label,
  lead,
  pin,
  wideOnly,
  corner,
  side,
  full,
  ...props
}: ComponentProps<"td"> & {
  numeric?: boolean;
  /** Column name shown above the value when the row is stacked. Cells without it span the whole card. */
  label?: string;
  /** The cell that names the row: first and full width when stacked. */
  lead?: boolean;
  /** Stays in view while a wide table scrolls sideways. */
  pin?: boolean;
  /** Left out when stacked (row numbers). */
  wideOnly?: boolean;
  /** An icon menu: sits in the card's top corner when stacked. */
  corner?: boolean;
  /** The row's status: sits beside the name when stacked. */
  side?: boolean;
  /** Takes the whole card width when stacked, with its label. */
  full?: boolean;
}) {
  return (
    <td
      role="cell"
      data-label={label}
      data-lead={lead || undefined}
      data-pin={pin || undefined}
      data-wide={wideOnly || undefined}
      data-corner={corner || undefined}
      data-side={side || undefined}
      data-full={full || undefined}
      className={cn("px-4 py-3", numeric ? cn("whitespace-nowrap tabular", NUMERIC) : "text-start", className)}
      {...props}
    />
  );
}

export function Tr({ className, ...props }: ComponentProps<"tr">) {
  return <tr role="row" className={cn("transition-colors hover:bg-surface-2", className)} {...props} />;
}

/** The link that opens a row. In the stacked layout the whole card is its target; other controls stay above it. */
export function RowLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        "row-link rounded-sm font-medium text-ink-900 hover:underline focus-visible:outline-2 focus-visible:outline-gold-500",
        className,
      )}
      {...props}
    />
  );
}
