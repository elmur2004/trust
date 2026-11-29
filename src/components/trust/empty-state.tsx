import { cn } from "@/lib/utils";

/** Friendly empty state: a line illustration in ink + gold, one sentence, at most one action (design system §6). */
export function EmptyState({
  title,
  body,
  action,
  className,
}: {
  title: React.ReactNode;
  body?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 px-6 py-12 text-center", className)}>
      <svg width="96" height="72" viewBox="0 0 96 72" fill="none" aria-hidden className="mb-2">
        <rect x="14" y="20" width="68" height="44" rx="10" stroke="var(--ink-300)" strokeWidth="2" />
        <path d="M14 34h68" stroke="var(--ink-200)" strokeWidth="2" />
        <path d="M48 6l6 10H42l6-10z" fill="var(--gold-400)" />
        <circle cx="34" cy="48" r="4" stroke="var(--gold-500)" strokeWidth="2" />
        <path d="M46 48h22" stroke="var(--ink-300)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <p className="font-display text-base text-ink-900">{title}</p>
      {body ? <p className="max-w-sm text-sm text-ink-500">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
