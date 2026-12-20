import Image from "next/image";
import { cn } from "@/lib/utils";

/** TRUST mark on an ink tile + wordmark. `compact` hides the wordmark (collapsed sidebar, field header). */
export function Logo({ compact, tagline, className }: { compact?: boolean; tagline?: string; className?: string }) {
  return (
    <div className={cn("flex max-w-full min-w-0 items-center gap-3", className)}>
      <div className="grid size-10 shrink-0 place-items-center rounded-panel bg-ink-950">
        <Image src="/brand/trust-mark.png" alt={compact ? "TRUST" : ""} width={18} height={24} priority />
      </div>
      {compact ? null : (
        <div className="min-w-0 leading-tight">
          <p className="font-display text-base tracking-[0.3em] text-ink-900">TRUST</p>
          {tagline ? <p className="truncate text-[11px] text-gold-700">{tagline}</p> : null}
        </div>
      )}
    </div>
  );
}
