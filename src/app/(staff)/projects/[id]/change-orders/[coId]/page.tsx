import { notFound } from "next/navigation";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { ChangeOrderEditor } from "@/modules/projects/components/change-orders";
import { estimateLineOptions, getChangeOrder } from "@/modules/projects/work-repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "changeOrder");

export default async function ChangeOrderPage({ params }: { params: Promise<{ id: string; coId: string }> }) {
  const ctx = await requirePermission("finance.view");
  const { id, coId } = await params;
  const co = await getChangeOrder(ctx, coId);
  if (co.projectId !== id) notFound();
  const lines = can(ctx, "changeOrder.manage") && co.status === "DRAFT" ? await estimateLineOptions(ctx, id) : [];
  return <ChangeOrderEditor co={co} estimateLines={lines} />;
}
