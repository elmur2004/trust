"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Underline link tabs for a module's pages (catalog, project workspace…). */
export function SubNav({
  items,
  label,
}: {
  items: { href: string; label: string; exact?: boolean; disabled?: boolean }[];
  label: string;
}) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="mb-6 flex gap-1 overflow-x-auto border-b border-ink-200">
      {items.map((i) => {
        const active = path === i.href || (!i.exact && path.startsWith(`${i.href}/`));
        if (i.disabled)
          return (
            <span
              key={i.href}
              aria-disabled="true"
              className="-mb-px inline-flex h-10 cursor-not-allowed items-center border-b-2 border-transparent px-4 text-sm whitespace-nowrap text-ink-300"
            >
              {i.label}
            </span>
          );
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-10 items-center border-b-2 px-4 text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-gold-500",
              active ? "border-ink-950 text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
