/** The inbox by kind: the chosen tab and the site are in the address (`?type=&project=`). */
import Link from "next/link";
import { cn } from "@/lib/utils";

export function InboxTabs({
  label,
  tabs,
  current,
  projectId,
}: {
  label: string;
  tabs: { key: string; label: string; count: number }[];
  /** "" is "all". */
  current: string;
  projectId?: string;
}) {
  const href = (type: string) => {
    const q = new URLSearchParams({ ...(type ? { type } : {}), ...(projectId ? { project: projectId } : {}) });
    return q.size ? `/approvals?${q}` : "/approvals";
  };
  return (
    <nav aria-label={label} className="mb-3 flex flex-wrap gap-2 text-sm">
      {tabs.map((x) => (
        <Link
          key={x.key}
          href={href(x.key)}
          aria-current={x.key === current ? "page" : undefined}
          className={cn(
            "flex min-h-11 items-center gap-2 rounded-full border border-ink-200 px-4",
            "aria-[current=page]:border-ink-950 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream",
          )}
        >
          {x.label}
          <span className="tabular">{x.count}</span>
        </Link>
      ))}
    </nav>
  );
}
