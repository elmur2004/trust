"use client";
import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { useReturnFocus } from "./return-focus";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/** Mounted only while open (D.Portal), so it can remember who opened it. */
function Panel({ onCloseAutoFocus, ...props }: ComponentProps<typeof D.Content>) {
  return <D.Content onCloseAutoFocus={useReturnFocus(onCloseAutoFocus)} {...props} />;
}

export function DialogContent({
  className,
  children,
  closeLabel,
  ...props
}: ComponentProps<typeof D.Content> & { closeLabel: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-ink-950/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <Panel
        className={cn(
          "overlay-scroll fixed z-50 max-h-[calc(100dvh-2rem)] bg-surface shadow-pop focus:outline-none",
          // phones: a sheet at the bottom edge, in reach of the thumb and above the home indicator
          "inset-x-0 bottom-0 rounded-t-card",
          "sm:inset-x-auto sm:start-1/2 sm:top-1/2 sm:bottom-auto sm:w-[calc(100%-2rem)] sm:max-w-lg sm:-translate-y-1/2 sm:rounded-card sm:ltr:-translate-x-1/2 sm:rtl:translate-x-1/2",
          "data-[state=open]:animate-in data-[state=open]:fade-in-0 max-sm:data-[state=open]:slide-in-from-bottom-8 sm:data-[state=open]:zoom-in-95",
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

export function DialogTitle({ className, ...props }: ComponentProps<typeof D.Title>) {
  return <D.Title className={cn("pe-10 font-display text-lg text-ink-900", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof D.Description>) {
  return <D.Description className={cn("mt-1 text-sm text-ink-500", className)} {...props} />;
}
