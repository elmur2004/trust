import { FileDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** "صدّر Excel": the page's list with its filters, from GET /api/export/[kind]. */
export function ExportButton({ kind, params = {} }: { kind: string; params?: Record<string, string | undefined> }) {
  const t = useTranslations("export");
  const query = new URLSearchParams(
    Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined && e[1] !== ""),
  ).toString();
  return (
    <Button asChild variant="secondary">
      <a href={`/api/export/${kind}${query ? `?${query}` : ""}`} download>
        <FileDown aria-hidden />
        {t("button")}
      </a>
    </Button>
  );
}
