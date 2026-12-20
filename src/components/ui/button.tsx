import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Design system §2/§6: one filled `primary` per task. Repeated decisions inside rows and cards use `tonal`, so a
 * queue of ten items is not ten competing primaries. Refusals next to an approval use `quiet-danger`; the filled
 * `danger` is for confirming a destructive step in a dialog. Touch screens get 44 px targets in every size.
 */
export const buttonVariants = cva(
  "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-ink-950 text-cream hover:bg-ink-900 active:bg-ink-700",
        secondary: "border border-ink-200 bg-surface text-ink-900 hover:bg-ink-100 active:bg-ink-200",
        ghost: "text-ink-700 hover:bg-ink-100 active:bg-ink-200",
        tonal: "bg-gold-100 text-ink-950 hover:bg-gold-200 active:bg-gold-300",
        danger: "bg-danger-600 text-white hover:bg-danger-700 active:bg-danger-700",
        "quiet-danger": "text-danger-600 hover:bg-danger-50 active:bg-danger-50",
        gold: "text-ink-950 bg-gold-gradient hover:opacity-95",
      },
      size: {
        lg: "h-12 px-6 text-base",
        md: "h-10 px-4 text-sm pointer-coarse:h-11",
        sm: "h-8 px-3 text-sm pointer-coarse:h-11 pointer-coarse:px-3.5",
        icon: "size-10 pointer-coarse:size-11",
        "icon-sm": "size-8 pointer-coarse:size-11",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

const WRAP = "h-auto min-h-10 max-w-full py-1.5 whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11";

export interface ButtonProps extends ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  /** A long label in a narrow card may take two lines (phones with enlarged text) instead of running out of it. */
  wrap?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild,
  loading,
  wrap,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), wrap && WRAP, className);
  if (asChild)
    // Slot needs exactly one element child (no spinner sibling)
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  return (
    <button className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading ? (
        <>
          {/* the label keeps its space (and its accessible name), so the button never changes size while it works */}
          <span className="inline-flex items-center gap-2 opacity-0">{children}</span>
          <span className="absolute inset-0 grid place-items-center">
            <Loader2 className="animate-spin" aria-hidden />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
