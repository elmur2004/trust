import { cn } from "@/lib/utils";

/** Friendly empty state: a small plan drawing in ink + gold, one sentence, at most one action (design system §6). */
export function EmptyState({
  as: Title = "p",
  title,
  body,
  action,
  className,
}: {
  /** "h1" when the message is the whole page. */
  as?: "p" | "h1";
  title: React.ReactNode;
  body?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 px-6 py-12 text-center", className)}>
      {/* an unbuilt room with its dimension lines: nothing here yet */}
      <svg width="104" height="76" viewBox="0 0 104 76" fill="none" aria-hidden className="mb-1">
        <path d="M22 22h66v42H56M38 64H22V22" stroke="var(--ink-300)" strokeWidth="2.5" />
        <path d="M38 64a18 18 0 0 1 18-18v18" stroke="var(--ink-300)" strokeWidth="1.25" />
        <path d="M22 9h66M22 5v8M88 5v8M9 22v42M5 22h8M5 64h8" stroke="var(--gold-500)" strokeWidth="1.25" />
      </svg>
      <Title className="font-display text-base text-ink-900">{title}</Title>
      {body ? <p className="max-w-sm text-sm text-ink-500">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
