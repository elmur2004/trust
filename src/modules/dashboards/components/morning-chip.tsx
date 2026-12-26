import { useTranslations } from "next-intl";
import { StatusChip } from "@/components/trust/status-chip";

const CHIP = {
  RUNNING: { tone: "success", key: "running" },
  MATERIALS_ON_THE_WAY: { tone: "info", key: "materials" },
  NO_WORK_TODAY: { tone: "neutral", key: "noWork" },
} as const;

/** What a site said this morning; a site that has not posted stands out. */
export function MorningChip({ status }: { status: keyof typeof CHIP | null }) {
  const t = useTranslations("dashboard.today");
  const c = status ? CHIP[status] : ({ tone: "warning", key: "silent" } as const);
  return <StatusChip tone={c.tone}>{t(c.key)}</StatusChip>;
}
