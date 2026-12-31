"use client";
import { ChevronLeft, ChevronRight, FilterX, Loader2, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { EmptyState } from "@/components/trust/empty-state";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input, NativeSelect } from "@/components/ui/input";
import { addDays } from "@/lib/time";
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

/**
 * Search + filters above a list. On a phone the search stands beside the action, or above it when both don't fit, and
 * the filters become one strip that scrolls sideways, so the list starts near the top of the screen instead of under
 * three rows of controls.
 */
export function FilterBar({
  search,
  children,
  action,
  below,
}: {
  search?: React.ReactNode;
  children?: React.ReactNode;
  /** The list's one primary action ("new…"): beside the search on a phone, at the end of the row on a desktop. */
  action?: React.ReactNode;
  /** Many filters: they get their own line under the search on a desktop too. */
  below?: boolean;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {search ? (
        <div className="flex min-w-0 flex-1 basis-36 md:max-w-md md:min-w-64 [&>*]:min-w-0">{search}</div>
      ) : null}
      {children ? (
        <div
          className={cn(
            "no-scrollbar flex items-center gap-2 max-md:order-last max-md:-mx-4 max-md:w-screen max-md:overflow-x-auto max-md:px-4 max-md:py-0.5 md:flex-wrap [&>*]:shrink-0",
            below && "md:order-last md:w-full",
          )}
        >
          {children}
        </div>
      ) : null}
      {action ? <div className="ms-auto flex shrink-0 gap-2">{action}</div> : null}
    </div>
  );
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
  const { sp, set, pending } = useUrlParams();
  const url = sp.get(param) ?? "";
  const [v, setV] = useState(url);
  // `sent` is what this box last wrote to the URL: any other value came from outside (Back, "clear filters")
  const [sent, setSent] = useState(url);
  const [seen, setSeen] = useState(url);
  if (url !== seen) {
    setSeen(url);
    if (url !== sent) {
      setSent(url);
      setV(url);
    }
  }
  useEffect(() => {
    if (v === sent) return;
    const t = setTimeout(() => {
      setSent(v);
      set({ [param]: v });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  return (
    <div className={cn("relative min-w-48 flex-1", className)}>
      {pending ? (
        <Loader2
          className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 animate-spin text-ink-500"
          aria-hidden
        />
      ) : (
        <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-ink-500" aria-hidden />
      )}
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

/**
 * Empty list: with filters on, it says the filters are the reason and offers to clear them; without any, it shows
 * `children` (the first-use message). `ignore` lists params that are views, not filters.
 */
export function ListEmpty({ ignore = [], children }: { ignore?: string[]; children: React.ReactNode }) {
  const { sp, set } = useUrlParams();
  const t = useTranslations("common");
  const active = [...new Set(sp.keys())].filter((k) => k !== "page" && !ignore.includes(k) && sp.get(k));
  if (active.length === 0) return children;
  return (
    <EmptyState
      title={t("noMatches")}
      body={t("noMatchesBody")}
      action={
        <Button variant="secondary" onClick={() => set(Object.fromEntries(active.map((k) => [k, null])))}>
          <FilterX aria-hidden />
          {t("clearFilters")}
        </Button>
      }
    />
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
        size="icon"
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
        size="icon"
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
  const locale = useLocale();
  const weekday = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
  const shift = (n: number) => set({ [param]: addDays(value, n) });
  return (
    <div className="flex flex-wrap items-center gap-1" aria-busy={pending}>
      <p className="me-2 text-sm font-medium text-ink-900">{weekday}</p>
      <Button size="icon" variant="ghost" aria-label={prevLabel} onClick={() => shift(-1)}>
        <ChevronRight aria-hidden className="ltr:rotate-180" />
      </Button>
      <DateInput
        aria-label={label}
        required
        className="w-40"
        value={value}
        onValueChange={(v) => v && set({ [param]: v })}
      />
      <Button size="icon" variant="ghost" aria-label={nextLabel} onClick={() => shift(1)}>
        <ChevronLeft aria-hidden className="ltr:rotate-180" />
      </Button>
    </div>
  );
}

/** Month stepper ("2026-12"). `<input type="month">` is missing in Safari and Firefox, so the month is stepped. */
export function MonthParam({
  param = "month",
  value,
  prevLabel,
  nextLabel,
}: {
  param?: string;
  value: string;
  prevLabel: string;
  nextLabel: string;
}) {
  const { set, pending } = useUrlParams();
  const locale = useLocale();
  const name = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}-01T00:00:00Z`));
  const shift = (n: number) => {
    const d = new Date(`${value}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    set({ [param]: d.toISOString().slice(0, 7) });
  };
  return (
    <div className="flex w-fit max-w-full items-center gap-1" aria-busy={pending}>
      <Button size="icon" variant="ghost" aria-label={prevLabel} onClick={() => shift(-1)}>
        <ChevronRight aria-hidden className="ltr:rotate-180" />
      </Button>
      <p aria-live="polite" className="min-w-0 basis-32 text-center text-sm font-medium text-ink-900 tabular">
        {name}
      </p>
      <Button size="icon" variant="ghost" aria-label={nextLabel} onClick={() => shift(1)}>
        <ChevronLeft aria-hidden className="ltr:rotate-180" />
      </Button>
    </div>
  );
}
