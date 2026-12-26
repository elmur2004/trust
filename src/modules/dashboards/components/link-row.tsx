import { ChevronLeft } from "lucide-react";
import Link from "next/link";

/** One line of a board that opens its screen: label, figure, chevron; 48 px tall. */
export function LinkRow({ href, label, figure }: { href: string; label: React.ReactNode; figure?: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex min-h-12 flex-wrap items-center gap-x-3 rounded-lg px-3 py-2.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500"
    >
      <span className="min-w-0 flex-1 basis-24 text-ink-900">{label}</span>
      {figure ? <span className="text-[min(1em,4.5vw)] font-medium text-ink-900 tabular">{figure}</span> : null}
      <ChevronLeft className="size-4 shrink-0 text-ink-400 ltr:-scale-x-100" aria-hidden />
    </Link>
  );
}
