import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { MonthParam } from "@/components/trust/url-filters";
import { requirePermission } from "@/lib/auth/session";
import { todayCairo } from "@/lib/time";
import { MonthSheet } from "@/modules/attendance/components/staff";
import { monthSheet } from "@/modules/attendance/repo";

const q = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional()
    .catch(undefined),
});

export default async function SheetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("attendance.view");
  const { month } = q.parse(await searchParams);
  const tc = await getTranslations("common");
  const m = month ?? todayCairo().slice(0, 7);
  return (
    <>
      <div className="mb-4">
        <MonthParam value={m} prevLabel={tc("prevMonth")} nextLabel={tc("nextMonth")} />
      </div>
      <MonthSheet sheet={await monthSheet(ctx, m)} />
    </>
  );
}
