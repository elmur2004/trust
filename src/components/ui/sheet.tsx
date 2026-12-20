"use client";
import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { useReturnFocus } from "./return-focus";

/** Side drawer on the end side (left in RTL). Used for quick-edit panels (design system §6 "Sheet"). */
export const Sheet = D.Root;
export const SheetTrigger = D.Trigger;
export const SheetClose = D.Close;

/** Mounted only while open (D.Portal), so it can remember who opened it. */
function Panel({ onCloseAutoFocus, ...props }: ComponentProps<typeof D.Content>) {
  return <D.Content onCloseAutoFocus={useReturnFocus(onCloseAutoFocus)} {...props} />;
}

export function SheetContent({
  className,
  children,
  closeLabel,
  wide,
  ...props
}: ComponentProps<typeof D.Content> & { closeLabel: string; wide?: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-ink-950/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <Panel
        aria-describedby={undefined}
        className={cn(
          "fixed inset-y-0 end-0 z-50 flex w-full flex-col bg-surface shadow-pop focus:outline-none",
          wide ? "max-w-3xl" : "max-w-xl",
          "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
          "ltr:data-[state=open]:slide-in-from-right rtl:data-[state=open]:slide-in-from-left",
          className,
        )}
        {...props}
      >
        {children}
        <D.Close
          className="absolute end-3 top-3 grid size-10 place-items-center rounded-control text-ink-500 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 pointer-coarse:size-11"
          aria-label={closeLabel}
        >
          <X className="size-4" aria-hidden />
        </D.Close>
      </Panel>
    </D.Portal>
  );
}

export function SheetHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("border-b border-ink-200 px-5 py-5 pe-16 sm:px-6 sm:pe-16", className)} {...props} />;
}

export function SheetBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("overlay-scroll flex-1 space-y-4", className)} {...props} />;
}

export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex justify-end gap-2 border-t border-ink-200 bg-surface px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6",
        className,
      )}
      {...props}
    />
  );
}

export function SheetTitle({ className, ...props }: ComponentProps<typeof D.Title>) {
  return <D.Title className={cn("font-display text-lg text-ink-900", className)} {...props} />;
}

export function SheetDescription({ className, ...props }: ComponentProps<typeof D.Description>) {
  return <D.Description className={cn("mt-1 text-sm text-ink-500", className)} {...props} />;
}
