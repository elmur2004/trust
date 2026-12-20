"use client";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/**
 * Appears at the bottom of the screen once rows are ticked, so the bulk action is in reach wherever the list is
 * scrolled to. Renders nothing with an empty selection.
 */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("common");
  if (count === 0) return null;
  return (
    <div
      role="region"
      aria-label={t("selectionActions")}
      className="sticky bottom-3 z-20 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-2 rounded-panel bg-ink-950 py-2 ps-4 pe-2 text-sm text-cream shadow-raised"
    >
      <span role="status" className="pe-2">
        {t("selected", { n: count })}
      </span>
      {children}
      <Button
        variant="ghost"
        size="icon"
        className="text-cream hover:bg-ink-900 hover:text-cream"
        aria-label={t("clearSelection")}
        onClick={onClear}
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}
