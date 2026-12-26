import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { FieldCustody } from "@/modules/custody/components/field-custody";
import { getSetting } from "@/modules/settings/service";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "myCustody");

export default async function FieldCustodyPage() {
  const ctx = await requirePermission("custody.spend", LIST);
  const t = await getTranslations("custody");
  const categories = (await getSetting(db, "custody.categories")) as unknown as string[];
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("fieldTitle")}</h1>
      <FieldCustody userId={ctx.userId} categories={categories} />
    </div>
  );
}
