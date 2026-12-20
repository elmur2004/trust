"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Underline link tabs for a module's pages (catalog, project workspace…). On a phone the strip scrolls sideways; the
 * current page's tab is brought into view so people always see where they are.
 */
export function SubNav({
  items,
  label,
}: {
  items: { href: string; label: string; disabled?: boolean }[];
  label: string;
}) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // the closest tab wins, so a detail page (/payroll/<run>) still shows the list it came from
  const current = items
    .filter((i) => !i.disabled && (path === i.href || path.startsWith(`${i.href}/`)))
    .reduce<string | null>((best, i) => (best && best.length >= i.href.length ? best : i.href), null);
  useEffect(() => {
    const strip = nav.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !tab || strip.scrollWidth <= strip.clientWidth) return;
    // scroll the strip only: scrollIntoView would also move the page
    const s = strip.getBoundingClientRect();
    const b = tab.getBoundingClientRect();
    strip.scrollBy({ left: b.left + b.width / 2 - (s.left + s.width / 2) });
  }, [path]);
  return (
    <nav
      ref={nav}
      aria-label={label}
      className="mb-6 no-scrollbar flex gap-1 overflow-x-auto border-b border-ink-200 max-md:-mx-4 max-md:px-4"
    >
      {items.map((i) => {
        const active = i.href === current;
        if (i.disabled)
          return (
            <span
              key={i.href}
              aria-disabled="true"
              className="-mb-px inline-flex h-11 cursor-not-allowed items-center border-b-2 border-transparent px-4 text-sm whitespace-nowrap text-ink-400"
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
              "-mb-px inline-flex h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500 md:px-4",
              active ? "border-ink-950 font-medium text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
