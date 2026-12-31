"use client";
import { FileSpreadsheet, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ComponentProps, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { FileName } from "@/components/trust/file-name";
import { cn } from "@/lib/utils";

/**
 * One file, picked or dropped, in the app's own words. Use it instead of `<input type="file">`, which says "Choose
 * File" in the browser's language. The real input lies over the box, so the label, the tap, the keyboard and a dropped
 * file all reach it. It is emptied once its file is taken: a file corrected and picked again is a new one to it, and
 * leaving the picker keeps the last choice.
 */
export function FileInput({
  file,
  onFile,
  disabled,
  className,
  "aria-describedby": describedBy,
  ...props
}: Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "ref"> & {
  file: File | null;
  onFile: (file: File | null) => void;
}) {
  const t = useTranslations("upload");
  const input = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const [over, setOver] = useState(false);
  const take = () => {
    const picked = input.current?.files?.[0];
    if (!picked) return;
    input.current!.value = "";
    onFile(picked);
  };
  // picked before the page was ready: it is in the box, and nobody was told
  const early = useEffectEvent(take);
  useEffect(() => {
    const soon = setTimeout(() => early());
    return () => clearTimeout(soon);
  }, []);

  return (
    <div
      className={cn(
        "relative flex min-h-11 items-center gap-2.5 rounded-control border bg-surface ps-4 transition-colors",
        file ? "border-ink-200 pe-0.5" : "border-dashed border-ink-300 pe-4",
        disabled
          ? "bg-ink-100"
          : "hover:border-gold-500 has-[input:focus-visible]:border-gold-500 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-gold-500",
        over && "border-gold-500 bg-gold-50",
        className,
      )}
    >
      <FileSpreadsheet aria-hidden className={cn("size-4.5 shrink-0", file ? "text-gold-700" : "text-ink-500")} />
      <span id={nameId} className="my-2 line-clamp-2 min-w-0 flex-1 wrap-anywhere">
        {file ? (
          <FileName name={file.name} />
        ) : (
          <span className="text-ink-500">
            {t("pickFile")} <span className="pointer-coarse:hidden">{t("orDrop")}</span>
          </span>
        )}
      </span>
      <input
        ref={input}
        // without one, the browser says "No file chosen" over it, in its own language
        title=""
        {...props}
        type="file"
        disabled={disabled}
        aria-describedby={[describedBy, nameId].filter(Boolean).join(" ")}
        className="absolute inset-0 size-full cursor-pointer opacity-0 file:cursor-pointer disabled:cursor-not-allowed"
        onChange={take}
        onDragEnter={() => setOver(true)}
        onDragLeave={() => setOver(false)}
        onDrop={() => setOver(false)}
      />
      {file && !disabled ? (
        <button
          type="button"
          aria-label={t("remove", { name: file.name })}
          className="relative grid size-10 shrink-0 place-items-center rounded-lg text-ink-500 hover:bg-ink-100 hover:text-ink-900 pointer-coarse:size-11"
          onClick={() => {
            onFile(null);
            input.current?.focus();
          }}
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
