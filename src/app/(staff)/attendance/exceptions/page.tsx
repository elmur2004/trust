import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { ExceptionsQueue } from "@/modules/attendance/components/staff";
import { exceptionsQueue } from "@/modules/attendance/repo";

const filter = z.object({
  status: z.enum(["OPEN", "CONFIRMED", "DISMISSED"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});

export default async function ExceptionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("attendance.reviewExceptions");
  const f = filter.parse(await searchParams);
  return <ExceptionsQueue page={await exceptionsQueue(ctx, f)} pageNo={f.page} status={f.status ?? "OPEN"} />;
}
