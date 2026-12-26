"use client";
/** The first load of a chat failed: say so and offer to try again. */
import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("chat");
  return (
    <li className="flex flex-col items-start gap-2">
      <p className="text-sm text-danger-600" role="alert">
        {t("loadFailed")}
      </p>
      <Button variant="secondary" className="min-h-11" onClick={onRetry}>
        <RotateCw aria-hidden />
        {t("retry")}
      </Button>
    </li>
  );
}
