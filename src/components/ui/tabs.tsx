"use client";
import { Tabs as T } from "radix-ui";
import { createContext, useContext, type ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const Tabs = T.Root;
export const TabsContent = T.Content;

const PillCtx = createContext(false);

/** Underline tabs (default) or pill tabs (portal / segmented). Radix handles RTL arrow keys via DirectionProvider. */
export function TabsList({ className, pill = false, ...props }: ComponentProps<typeof T.List> & { pill?: boolean }) {
  return (
    <PillCtx.Provider value={pill}>
      <T.List
        className={cn(
          pill
            ? "inline-flex gap-1 rounded-full bg-ink-100 p-1"
            : "no-scrollbar flex gap-1 overflow-x-auto border-b border-ink-200",
          className,
        )}
        {...props}
      />
    </PillCtx.Provider>
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof T.Trigger>) {
  const pill = useContext(PillCtx);
  return (
    <T.Trigger
      className={cn(
        "inline-flex items-center gap-2 px-4 text-sm whitespace-nowrap text-ink-500 transition-colors hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-gold-500 disabled:opacity-50",
        pill
          ? "h-9 rounded-full data-[state=active]:bg-ink-950 data-[state=active]:text-cream pointer-coarse:h-11"
          : "-mb-px h-10 border-b-2 border-transparent data-[state=active]:border-ink-950 data-[state=active]:text-ink-900 pointer-coarse:h-11",
        className,
      )}
      {...props}
    />
  );
}

/** Count chip inside a tab: "يحتاج مراجعة (4)". */
export function TabCount({ n }: { n: number }) {
  return <span className="rounded-full bg-ink-100 px-2 text-xs text-ink-700 tabular">{n}</span>;
}
