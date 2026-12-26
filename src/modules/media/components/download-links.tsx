"use client";
/** "تنزيل الكل" / "تنزيل (n)": one link, or numbered parts when the photos don't fit in one ZIP. */
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function DownloadLinks({
  links,
  label,
  variant = "secondary",
}: {
  links: { href: string; part: number }[];
  label: string;
  variant?: "secondary" | "ghost";
}) {
  const t = useTranslations("gallery");
  const [first] = links;
  if (!first) return null;
  if (links.length === 1)
    return (
      <Button asChild variant={variant} className="min-h-11">
        <a href={first.href} download>
          <Download aria-hidden />
          {label}
        </a>
      </Button>
    );
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-ink-700">{t("inParts", { label, n: links.length })}</span>
      {links.map((l) => (
        <Button key={l.part} asChild variant={variant} className="min-h-11">
          <a href={l.href} download>
            <Download aria-hidden />
            {t("part", { n: l.part })}
          </a>
        </Button>
      ))}
    </div>
  );
}
