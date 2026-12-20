"use client";
import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "./empty-state";

/** Shared body for route-group error.tsx boundaries: friendly Arabic message + retry. */
export function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="rounded-card bg-surface shadow-card">
      <EmptyState
        as="h1"
        title={t("errors.INTERNAL")}
        body={error.digest ? <bdi className="text-xs text-ink-500">{error.digest}</bdi> : undefined}
        action={
          <Button variant="secondary" onClick={reset}>
            <RotateCcw aria-hidden />
            {t("common.retry")}
          </Button>
        }
      />
    </div>
  );
}
