"use client";
/** The small inputs of the take-off tables: a number that may be typed as a sum. */
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { settled, WANTS, type Wants } from "../takeoff-model";

export const CELL = "h-10 px-2 pointer-coarse:h-11";
/** On a phone the numbers stand side by side as long as a figure fits in each, whatever the size of the text. */
export const CELLS = "grid grid-cols-[repeat(auto-fit,minmax(3.75rem,1fr))] items-end gap-2";

const wrongId = (w: Wants) => `takeoff-wrong-${w}`;
/** What each cell takes, once for the page: a cell with something else in it is described by its line. */
export function WrongHints() {
  const t = useTranslations("estimates.takeoff");
  return (
    <div hidden>
      {WANTS.map((w) => (
        <p key={w} id={wrongId(w)}>
          {t(`wrong.${w}`)}
        </p>
      ))}
    </div>
  );
}

export function NumberCell({
  id,
  label,
  value,
  valid,
  wants = "number",
  disabled,
  placeholder,
  className,
  "aria-describedby": describedBy,
  onChange,
  onSettled,
  onEnter,
  onPaste,
}: {
  id?: string;
  label: string;
  value: string;
  valid: boolean;
  wants?: Wants;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  /** The hint of the `Field` around it. */
  "aria-describedby"?: string;
  onChange: (value: string) => void;
  /** The cell was left. */
  onSettled?: () => void;
  onEnter?: () => void;
  /** True when the pasted text was taken as rows of a table. */
  onPaste?: (text: string) => boolean;
}) {
  return (
    <Input
      id={id}
      aria-label={label}
      inputMode={wants === "whole" || wants === "times" ? "numeric" : "decimal"}
      dir="ltr"
      className={cn(CELL, "text-end tabular", className)}
      disabled={disabled}
      placeholder={placeholder}
      value={value}
      aria-invalid={!valid || undefined}
      aria-describedby={[valid ? null : wrongId(wants), describedBy].filter(Boolean).join(" ") || undefined}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => onChange(e.target.value)}
      // "3.6+1.2" becomes what it comes to once it is typed
      onBlur={() => {
        const total = settled(value);
        if (total !== null && total !== value) onChange(total);
        onSettled?.();
      }}
      onPaste={(e) => {
        if (onPaste?.(e.clipboardData.getData("text"))) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !onEnter) return;
        e.preventDefault();
        onEnter();
      }}
    />
  );
}
