import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Design system §2/§6: primary = ink + cream, secondary = white + ink-200 border. Focus ring gold-500. */
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-ink-950 text-cream hover:bg-ink-900 active:bg-ink-700",
        secondary: "border border-ink-200 bg-surface text-ink-900 hover:bg-ink-100 active:bg-ink-200",
        ghost: "text-ink-700 hover:bg-ink-100 active:bg-ink-200",
        danger: "bg-danger-600 text-white hover:opacity-90 active:opacity-80",
        gold: "text-ink-950 bg-gold-gradient hover:opacity-95",
      },
      size: {
        lg: "h-12 px-6 text-base",
        md: "h-10 px-4 text-sm",
        sm: "h-8 px-3 text-sm",
        icon: "size-10",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export function Button({ className, variant, size, asChild, loading, disabled, children, ...props }: ButtonProps) {
  if (asChild)
    // Slot needs exactly one element child (no spinner sibling)
    return (
      <Slot.Root className={cn(buttonVariants({ variant, size }), className)} {...props}>
        {children}
      </Slot.Root>
    );
  const Comp = "button";
  return (
    <Comp
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={asChild ? undefined : disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && !asChild ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {children}
    </Comp>
  );
}
