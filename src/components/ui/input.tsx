import { cloneElement, type ComponentProps, isValidElement } from "react";
import { cn } from "@/lib/utils";

export const controlClass =
  "block w-full rounded-control border border-ink-200 bg-surface px-4 text-ink-900 placeholder:text-ink-500 transition-colors hover:border-ink-300 focus-visible:border-gold-500 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-gold-500 disabled:cursor-not-allowed disabled:bg-ink-100 disabled:text-ink-500 aria-invalid:border-danger-600";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(controlClass, "h-11", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(controlClass, "min-h-24 py-3", className)} {...props} />;
}

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  // the chevron's own room: a long option must not run under it (pe-9 comes after the control's px-4 in the CSS)
  return <select className={cn(controlClass, "h-11 select-chevron pe-9 text-ellipsis", className)} {...props} />;
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("block text-sm font-medium text-ink-900", className)} {...props} />;
}

/** Label above, helper below, inline Arabic error (design system §7 Forms). The helper or error is read out with the control. */
export function Field({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const help = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control =
    help && isValidElement<{ id?: string; "aria-describedby"?: string }>(children) && children.props.id === id
      ? cloneElement(children, { "aria-describedby": children.props["aria-describedby"] ?? help })
      : children;
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {control}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs leading-5 text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
