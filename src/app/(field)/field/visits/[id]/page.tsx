import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { FieldVisits } from "@/modules/crm/components/field-visits";

export const generateMetadata = titleFrom("crm", "myVisits");

/** One visit, as a notification opens it. */
export default async function FieldVisitPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("visit.viewOwn", LIST);
  const t = await getTranslations("crm");
  const { id } = z.object({ id: z.string().min(1).max(64) }).parse(await params);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("myVisits")}</h1>
      <FieldVisits userId={ctx.userId} focusId={id} />
    </div>
  );
}
