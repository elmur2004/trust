"use client";
/**
 * Field PWA runtime, mounted once in the field layout: registers the service worker (production builds only — in
 * dev the unhashed chunks would be cached), runs the outbox sync loop, and shows the "قيد الإرسال" sheet.
 */
import { CloudUpload, RotateCcw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatQty } from "@/lib/money";
import type { OutboxItem } from "./outbox/db";
import { discard, retry, startSync, watchOutbox } from "./outbox/outbox";

export function FieldRuntime() {
  const t = useTranslations("field.outbox");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [open, setOpen] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
    const stop = startSync();
    const unwatch = watchOutbox(setItems);
    return () => {
      stop();
      unwatch();
    };
  }, []);

  if (items.length === 0) return null;
  const failed = items.filter((i) => i.status === "failed").length;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`fixed inset-x-4 bottom-20 z-40 flex min-h-12 items-center justify-center gap-2 rounded-full px-4 text-sm shadow-pop ${failed ? "bg-danger-600 text-cream" : "bg-ink-950 text-cream"}`}
      >
        <CloudUpload aria-hidden className="size-4" />
        {failed ? t("failedCount", { n: failed }) : t("pendingCount", { n: items.length })}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{t("title")}</SheetTitle>
            <SheetDescription>{t("hint")}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <ul className="space-y-3">
              {items.map((it) => {
                const overQty = Array.isArray(it.error?.details)
                  ? (it.error!.details as { message?: string; overQty?: string }[]).find(
                      (d) => d.message === "OVER_PLAN_REASON",
                    )?.overQty
                  : undefined;
                return (
                  <li key={it.id} className="rounded-2xl border border-ink-200 p-3">
                    <p className="font-medium text-ink-900">{it.label}</p>
                    <p className="text-xs text-ink-500">
                      {it.status === "failed"
                        ? it.error?.messageAr || (it.error && te.has(it.error.code) ? te(it.error.code) : t("failed"))
                        : t("waiting")}
                    </p>
                    {it.status === "failed" ? (
                      <div className="mt-2 space-y-2">
                        {overQty ? (
                          <Input
                            aria-label={t("overPlanReason", { qty: formatQty(overQty) })}
                            placeholder={t("overPlanReason", { qty: formatQty(overQty) })}
                            value={reasons[it.id] ?? ""}
                            onChange={(e) => setReasons((r) => ({ ...r, [it.id]: e.target.value }))}
                          />
                        ) : null}
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            className="min-h-11 flex-1"
                            disabled={!!overQty && (reasons[it.id] ?? "").trim().length < 3}
                            onClick={() => retry(it.id, overQty ? { varianceReason: reasons[it.id] } : {})}
                          >
                            <RotateCcw aria-hidden className="rtl:-scale-x-100" />
                            {t("retry")}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="min-h-11"
                            aria-label={`${t("discard")}: ${it.label}`}
                            onClick={() => discard(it.id)}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
