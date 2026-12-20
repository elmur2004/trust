"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Horizontal scroll area of a data table. Only when the table is really wider than its card does it become a
 * keyboard-focusable region with an edge shade on the side that still hides columns. When it fits, nothing clips, so
 * the header row can stick to the page. `relative` also keeps the sr-only caption from widening the whole page.
 */
export function TableScroller({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState<{ over: boolean; start: boolean; end: boolean } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      // the table's own width, not scrollWidth: that stops counting the overflow once the area no longer clips
      const max = ((el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0) - el.clientWidth;
      const x = Math.abs(el.scrollLeft); // negative in RTL
      const next = { over: max > 1, start: max > 1 && x > 4, end: max > 1 && x < max - 4 };
      setEdge((p) => (p && p.over === next.over && p.start === next.start && p.end === next.end ? p : next));
    };
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener("scroll", read, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", read);
    };
  }, []);

  return (
    <div
      className="table-frame"
      data-over={edge?.over || undefined}
      data-start={edge?.start || undefined}
      data-end={edge?.end || undefined}
    >
      <div
        ref={ref}
        className={cn(
          "table-scroller focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500",
          edge && !edge.over && "table-scroller-fits",
          className,
        )}
        {...(edge?.over ? { tabIndex: 0, role: "region", "aria-label": label } : {})}
      >
        {children}
      </div>
    </div>
  );
}
