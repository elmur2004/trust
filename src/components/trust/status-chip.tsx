import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/** Dot + label on the -50 fill with -600 text. Never colour alone (design system §2). */
const chip = cva("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", {
  variants: {
    tone: {
      success: "bg-success-50 text-success-600",
      warning: "bg-warning-50 text-warning-700",
      danger: "bg-danger-50 text-danger-600",
      info: "bg-info-50 text-info-600",
      gold: "bg-gold-50 text-gold-700",
      neutral: "bg-ink-100 text-ink-700",
    },
  },
  defaultVariants: { tone: "neutral" },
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
  children,
  className,
}: VariantProps<typeof chip> & { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn(chip({ tone }), className)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", dot[tone ?? "neutral"])} />
      {children}
    </span>
  );
}
