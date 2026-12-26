"use client";
import { FileDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Opens a PDF from /api/pdf/...: the tab is opened inside the click (popup blockers), the route answers 202 while
 * the worker renders, we poll HEAD and point the tab at the file when it is ready.
 */
export function usePdfOpener(
  /** A screen's own words for a refusal (by status); nothing: the general failure. */
  refusal?: (status: number) => string | undefined,
) {
  const t = useTranslations("estimates.pdf");
  const [busy, setBusy] = useState(false);
  const open = async (url: string) => {
    setBusy(true);
    const tab = window.open("about:blank", "_blank");
    try {
      for (let i = 0; i < 45; i++) {
        const r = await fetch(url, { method: "HEAD" });
        if (r.status === 200) {
          if (tab) tab.location.href = url;
          else window.open(url, "_blank");
          return;
        }
        if (r.status !== 202) {
          tab?.close();
          toast.error(refusal?.(r.status) ?? t("failed"));
          return;
        }
        if (i === 0) toast(t("preparing"));
        await new Promise((res) => setTimeout(res, 2000));
      }
      tab?.close();
      toast.error(t("timeout"));
    } finally {
      setBusy(false);
    }
  };
  return { open, busy };
}

export function PdfButton({ url, label }: { url: string; label: string }) {
  const { open, busy } = usePdfOpener();
  return (
    <Button variant="secondary" loading={busy} onClick={() => open(url)}>
      <FileDown aria-hidden />
      {label}
    </Button>
  );
}
