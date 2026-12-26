"use client";
/** "محفوظ من …": what is shown came from the phone, why, and a way to try again. */
import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import type { CachedRead } from "./cache";

/** The words for a refusal or a failed read: the server's own Arabic when it sent one. */
export function useRefusalText() {
  const te = useTranslations("errors");
  return (r: { code: string; message?: string; messageAr?: string }) =>
    r.message || r.messageAr || (te.has(r.code) ? te(r.code) : te("INTERNAL"));
}

export function KeptNotice<T>({ read }: { read: CachedRead<T> & { retry: () => void } }) {
  const t = useTranslations("field.kept");
  const tc = useTranslations("common");
  const text = useRefusalText();
  if (!read.savedAt && !read.error) return null;
  return (
    <div role="status" className="space-y-2 rounded-2xl bg-warning-50 p-3 text-sm text-warning-700">
      {read.savedAt ? (
        <p>
          {t("savedFrom")} <DateText value={new Date(read.savedAt)} time />
        </p>
      ) : null}
      <InlineError error={read.error ? text(read.error) : null} />
      <Button variant="secondary" className="min-h-12 w-full" onClick={read.retry}>
        <RotateCcw aria-hidden className="rtl:-scale-x-100" />
        {tc("retry")}
      </Button>
    </div>
  );
}
