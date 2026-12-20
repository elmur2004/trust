import { cn } from "@/lib/utils";

/**
 * A short column of labelled amounts that add up (totals panels, hero breakdowns). All values share one column, so
 * their decimals line up, and `total` draws the line above the sum.
 */
export function SumList({ className, ...props }: React.ComponentProps<"dl">) {
  return <dl className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm", className)} {...props} />;
}

export function SumRow({
  label,
  children,
  strong,
  total,
  className,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  strong?: boolean;
  total?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "col-span-2 grid grid-cols-subgrid items-baseline",
        total && "mt-1 border-t border-ink-300 pt-3",
        className,
      )}
    >
      <dt className={strong || total ? "font-medium text-ink-900" : "text-ink-500"}>{label}</dt>
      <dd
        className={cn(
          "text-[min(1em,4.5vw)] tabular ltr:text-end rtl:text-start",
          (strong || total) && "font-medium text-ink-900",
        )}
      >
        {children}
      </dd>
    </div>
  );
}
