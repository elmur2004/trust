"use client";
import { FileText } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePdfOpener } from "@/components/trust/pdf-open";
import { Button } from "@/components/ui/button";

/**
 * A PDF in the portal. A plain link would show the "being prepared" answer as text on the first opening, so this
 * waits for the file. `name` tells screen readers which document it is.
 */
export function PortalPdfButton({
  url,
  label,
  name,
  className,
}: {
  url: string;
  label: string;
  name?: string;
  className?: string;
}) {
  const t = useTranslations("portalPages");
  // 423: the portal lock; say what the page says about the amount due
  const { open, busy } = usePdfOpener((status) => (status === 423 ? t("documentsLocked") : undefined));
  return (
    <Button
      variant="secondary"
      size="sm"
      className={className}
      loading={busy}
      aria-label={name ? `${label} ${name}` : undefined}
      onClick={() => open(url)}
    >
      <FileText aria-hidden />
      {label}
    </Button>
  );
}
