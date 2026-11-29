"use client";
import { ChevronDown, Loader2, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { controlClass } from "./input";

export interface ComboOption {
  id: string;
  label: string;
  hint?: string;
}

/**
 * Async search combobox (WAI-ARIA combobox + listbox). Typing searches (debounced); ↑/↓/Home/End move, Enter
 * picks, Esc or Tab closes. The list renders in a Radix popover layer, so it is never clipped by a scrolling
 * sheet and stacks correctly inside dialogs. Used by the BOM editor and the estimate grid.
 */
export function Combobox<T extends ComboOption>({
  value,
  onChange,
  search,
  placeholder,
  emptyText,
  loadingText,
  clearLabel,
  id,
  autoFocus,
  disabled,
  className,
  inputClassName,
  onEscape,
  "aria-label": ariaLabel,
}: {
  value: T | null;
  onChange: (v: T | null) => void;
  search: (q: string) => Promise<T[]>;
  placeholder?: string;
  emptyText: string;
  loadingText: string;
  clearLabel?: string;
  id?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  onEscape?: () => void;
  "aria-label"?: string;
}) {
  const auto = useId();
  const inputId = id ?? auto;
  const listId = `${inputId}-list`;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<T[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await search(q);
        if (my === seq.current) {
          setItems(r);
          setActive(0);
        }
      } finally {
        if (my === seq.current) setLoading(false);
      }
    }, 150);
    return () => clearTimeout(t);
  }, [q, open, search]);

  const close = () => {
    setOpen(false);
    setQ("");
  };
  const pick = (it: T) => {
    onChange(it);
    close();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const last = items.length - 1;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (last >= 0) setActive((a) => Math.min(a + 1, last));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (last >= 0) setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Home" && open && last >= 0) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && open && last >= 0) {
      e.preventDefault();
      setActive(last);
    } else if (e.key === "Enter") {
      if (open && items[active]) {
        e.preventDefault();
        e.stopPropagation();
        pick(items[active]!);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else onEscape?.();
    } else if (e.key === "Tab") {
      close();
    }
  };

  const activeId = open && items[active] ? `${listId}-${items[active]!.id}` : undefined;

  return (
    <Popover.Root open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <Popover.Anchor asChild>
        <div ref={anchorRef} className={cn("relative", className)}>
          <input
            id={inputId}
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            aria-label={ariaLabel}
            autoComplete="off"
            autoFocus={autoFocus}
            disabled={disabled}
            className={cn(controlClass, "h-11 pe-16", inputClassName)}
            placeholder={value?.label ?? placeholder}
            value={open ? q : (value?.label ?? "")}
            onFocus={() => setOpen(true)}
            onBlur={close}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onKeyDown={onKey}
          />
          <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-ink-400">
            {loading && open ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <ChevronDown className="size-4" aria-hidden />
            )}
          </span>
          {value && clearLabel && !disabled ? (
            <button
              type="button"
              className="absolute inset-y-0 end-8 my-auto grid size-8 place-items-center rounded-full text-ink-400 hover:bg-ink-100 hover:text-ink-700"
              aria-label={clearLabel}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChange(null)}
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (anchorRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          className="z-[60] w-[var(--radix-popper-anchor-width)] min-w-60 rounded-panel bg-surface p-1 shadow-pop ring-1 ring-ink-200"
        >
          <ul id={listId} role="listbox" aria-label={ariaLabel} className="max-h-72 overflow-y-auto">
            {items.length === 0 ? (
              <li role="status" className="px-3 py-2 text-sm text-ink-500">
                {loading ? loadingText : emptyText}
              </li>
            ) : (
              items.map((it, i) => (
                <li
                  key={it.id}
                  id={`${listId}-${it.id}`}
                  role="option"
                  aria-selected={value?.id === it.id}
                  className={cn(
                    "flex cursor-pointer items-baseline justify-between gap-3 rounded-control px-3 py-2 text-sm",
                    i === active ? "bg-ink-100 text-ink-900" : "text-ink-700",
                  )}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(it);
                  }}
                >
                  <bdi className="min-w-0 truncate">{it.label}</bdi>
                  {it.hint ? (
                    <bdi className="shrink-0 text-xs text-ink-500" dir="auto">
                      {it.hint}
                    </bdi>
                  ) : null}
                </li>
              ))
            )}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
