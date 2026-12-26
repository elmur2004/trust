import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { FieldTasks } from "@/modules/tasks/components/field-tasks";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "myTasks");

export default async function FieldTasksPage() {
  const ctx = await requirePermission("task.complete", LIST);
  const t = await getTranslations("field.tasks");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      <FieldTasks userId={ctx.userId} />
    </div>
  );
}
