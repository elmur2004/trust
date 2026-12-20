import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * One figure with its label. With `href` the whole card opens the list behind the figure. Cards in a row share one
 * height (the grid stretches them), and the figure stays on one line down to a 2-column phone grid.
 */
export function KpiCard({
  label,
  value,
  icon,
  footer,
  href,
  tone = "default",
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: React.ReactNode;
  footer?: React.ReactNode;
  href?: string;
  /** "attention" marks a figure that needs someone today (gold edge, not colour alone: the label says what it is). */
  tone?: "default" | "attention";
  className?: string;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm leading-5 text-ink-500 max-sm:min-h-10">{label}</p>
        {icon ? (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gold-50 text-gold-700 [&_svg]:size-4">
            {icon}
          </span>
        ) : href ? (
          <ChevronLeft className="size-4 shrink-0 text-ink-400 ltr:-scale-x-100" aria-hidden />
        ) : null}
      </div>
      {/* sized by the card, not the screen: an amount in millions fits half a phone and a fifth of a desktop row */}
      <div className="@container pt-2">
        <p className="font-display text-[clamp(0.875rem,11.5cqi,1.5rem)] leading-8 text-ink-900 tabular">{value}</p>
      </div>
      {footer ? <div className="mt-1 text-xs leading-5 text-ink-500">{footer}</div> : null}
    </>
  );
  const box = cn(
    "flex min-w-0 flex-col rounded-card bg-surface p-4 shadow-card md:p-5",
    tone === "attention" && "ring-1 ring-gold-400",
    className,
  );
  return href ? (
    <Link
      href={href}
      className={cn(
        box,
        "transition-shadow hover:shadow-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500",
      )}
    >
      {body}
    </Link>
  ) : (
    <section className={box}>{body}</section>
  );
}

/** The one gold card per page (design system §2 "Accent / hero card"). */
export function HeroKpiCard({
  label,
  value,
  body,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  body?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-card p-5 text-ink-950 bg-gold-gradient md:p-6", className)}>
      <p className="text-sm font-medium">{label}</p>
      <div className="@container mt-2">
        <div className="font-display text-[min(1.5rem,11cqi)] leading-8">{value}</div>
      </div>
      {body ? <div className="mt-2 text-sm leading-6">{body}</div> : null}
    </section>
  );
}
