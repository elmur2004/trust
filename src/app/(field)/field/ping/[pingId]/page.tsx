import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { PingScreen } from "@/modules/attendance/components/ping-screen";
import { pingForUser } from "@/modules/attendance/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "ping");

export default async function PingPage({ params }: { params: Promise<{ pingId: string }> }) {
  const ctx = await requirePermission("attendance.checkIn", LIST);
  const { pingId } = await params;
  const ping = await pingForUser(ctx, pingId);
  if (!ping) notFound();
  const t = await getTranslations("field.attendance");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("pingTitle")}</h1>
      <PingScreen ping={ping} />
    </div>
  );
}
