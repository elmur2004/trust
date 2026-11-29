"use client";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Updates one or more search params (page resets to 1 unless set). Server pages re-render from the URL. */
export function useUrlParams() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const set = (patch: Record<string, string | null | undefined>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!("page" in patch)) next.delete("page");
    start(() => router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  return { sp, set, pending };
}

export function SearchBox({
  param = "q",
  placeholder,
  className,
}: {
  param?: string;
  placeholder: string;
  className?: string;
}) {
  const { sp, set } = useUrlParams();
  const [v, setV] = useState(sp.get(param) ?? "");
  useEffect(() => {
    const t = setTimeout(() => {
      if ((sp.get(param) ?? "") !== v) set({ [param]: v });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  return (
    <div className={cn("relative min-w-48 flex-1", className)}>
      <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-ink-400" aria-hidden />
      <Input
        type="search"
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="ps-9"
      />
    </div>
  );
}

export function SelectFilter({
  param,
  label,
  options,
  allLabel,
  className,
}: {
  param: string;
  label: string;
  options: { value: string; label: string }[];
  allLabel: string;
  className?: string;
}) {
  const { sp, set } = useUrlParams();
  return (
    <NativeSelect
      aria-label={label}
      className={cn("w-auto min-w-40", className)}
      value={sp.get(param) ?? ""}
      onChange={(e) => set({ [param]: e.target.value })}
    >
      <option value="">{allLabel}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </NativeSelect>
  );
}

export function Pager({
  page,
  total,
  pageSize,
  labels,
}: {
  page: number;
  total: number;
  pageSize: number;
  labels: { prev: string; next: string; of: string };
}) {
  const { set } = useUrlParams();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="flex items-center justify-end gap-2 px-4 py-3 text-sm text-ink-500" aria-label={labels.of}>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={page <= 1}
        onClick={() => set({ page: String(page - 1) })}
        aria-label={labels.prev}
      >
        <ChevronRight className="ltr:rotate-180" aria-hidden />
      </Button>
      <bdi dir="ltr" className="tabular">
        {page} / {pages}
      </bdi>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={page >= pages}
        onClick={() => set({ page: String(page + 1) })}
        aria-label={labels.next}
      >
        <ChevronLeft className="ltr:rotate-180" aria-hidden />
      </Button>
    </nav>
  );
}

/** A date in the URL (?date=YYYY-MM-DD), with previous/next day buttons. */
export function DateParam({
  param = "date",
  value,
  label,
  prevLabel,
  nextLabel,
}: {
  param?: string;
  value: string;
  label: string;
  prevLabel: string;
  nextLabel: string;
}) {
  const { set, pending } = useUrlParams();
  const shift = (n: number) => {
    const d = new Date(`${value}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    set({ [param]: d.toISOString().slice(0, 10) });
  };
  return (
    <div className="flex items-center gap-1" aria-busy={pending}>
      <Button size="icon" variant="ghost" aria-label={prevLabel} onClick={() => shift(-1)}>
        <ChevronRight aria-hidden className="ltr:rotate-180" />
      </Button>
      <Input
        type="date"
        dir="ltr"
        aria-label={label}
        className="w-40"
        value={value}
        onChange={(e) => e.target.value && set({ [param]: e.target.value })}
      />
      <Button size="icon" variant="ghost" aria-label={nextLabel} onClick={() => shift(1)}>
        <ChevronLeft aria-hidden className="ltr:rotate-180" />
      </Button>
    </div>
  );
}
