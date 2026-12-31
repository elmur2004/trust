import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Dot + label on the -50 fill with -600 text. Never colour alone (design system §2). `wrap`: it holds a sentence, which
 * takes as many lines as it needs, in a box whose corners don't cut into them.
 */
const chip = cva("inline-flex gap-1.5 px-2.5 text-xs font-medium", {
  variants: {
    wrap: {
      true: "items-start rounded-control py-1 [&>:first-child]:mt-1.25",
      false: "items-center rounded-full py-0.5 whitespace-nowrap",
    },
    tone: {
      success: "bg-success-50 text-success-600",
      warning: "bg-warning-50 text-warning-700",
      danger: "bg-danger-50 text-danger-600",
      info: "bg-info-50 text-info-600",
      gold: "bg-gold-50 text-gold-700",
      neutral: "bg-ink-100 text-ink-700",
    },
  },
  defaultVariants: { tone: "neutral", wrap: false },
});

const dot: Record<NonNullable<VariantProps<typeof chip>["tone"]>, string> = {
  success: "bg-success-600",
  warning: "bg-warning-600",
  danger: "bg-danger-600",
  info: "bg-info-600",
  gold: "bg-gold-500",
  neutral: "bg-ink-400",
};

export function StatusChip({
  tone,
  wrap,
  children,
  className,
}: VariantProps<typeof chip> & { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn(chip({ tone, wrap }), className)}>
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", dot[tone ?? "neutral"])} />
      {children}
    </span>
  );
}
