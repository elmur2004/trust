import { cn } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  icon,
  footer,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-card bg-surface p-5 shadow-card", className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-500">{label}</p>
        {icon ? (
          <span className="grid size-9 place-items-center rounded-full bg-gold-50 text-gold-700 [&_svg]:size-4">
            {icon}
          </span>
        ) : null}
      </div>
      <p className="mt-3 font-display text-3xl text-ink-900 tabular">{value}</p>
      {footer ? <div className="mt-2 text-xs text-ink-500">{footer}</div> : null}
    </section>
  );
}

/** The one gold card per dashboard (design system §2 "Accent / hero card"). */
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
    <section className={cn("rounded-card p-6 text-ink-950 bg-gold-gradient", className)}>
      <p className="text-sm font-medium">{label}</p>
      <div className="mt-2 font-display text-2xl">{value}</div>
      {body ? <p className="mt-2 text-sm font-medium">{body}</p> : null}
    </section>
  );
}
