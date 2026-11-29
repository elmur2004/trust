import { cn } from "@/lib/utils";

/**
 * Plan vs actual (design system §4): striped gold track = plan, solid ink = actual, red tip when over.
 * `percent` is received / plan × 100 as a decimal string (1 dp) or null when there is no plan.
 */
export function PlanBar({ percent, label, className }: { percent: string | null; label: string; className?: string }) {
  const value = percent === null ? 0 : Math.max(0, Number(percent));
  const over = value > 100;
  const width = Math.min(100, value);
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(value, 999))}
      aria-valuetext={percent === null ? label : `${percent}%`}
      className={cn("relative h-2 w-full min-w-16 overflow-hidden rounded-full bg-plan-stripes", className)}
    >
      <div className="absolute inset-y-0 start-0 rounded-full bg-ink-950" style={{ width: `${width}%` }} />
      {over ? <div className="absolute inset-y-0 end-0 w-1.5 rounded-e-full bg-danger-600" aria-hidden /> : null}
    </div>
  );
}
