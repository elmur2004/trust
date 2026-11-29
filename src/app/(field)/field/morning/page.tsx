import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { MorningForm } from "@/modules/attendance/components/morning-form";
import { listProjects } from "@/modules/projects/repo";

export default async function MorningPage() {
  const ctx = await requirePermission("attendance.morningPost", LIST);
  const t = await getTranslations("field.morning");
  const projects = (await listProjects(ctx)).filter((p) => p.status === "ACTIVE");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      <MorningForm projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))} />
    </div>
  );
}
