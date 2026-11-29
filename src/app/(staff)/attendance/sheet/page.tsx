import { z } from "zod";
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
  return <MonthSheet sheet={await monthSheet(ctx, month ?? todayCairo().slice(0, 7))} />;
}
