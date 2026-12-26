import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { projectFor } from "@/modules/projects/cached";
import { ChangeOrdersList } from "@/modules/projects/components/change-orders";
import { listChangeOrders } from "@/modules/projects/work-repo";
import { isEnded } from "@/modules/projects/status";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "changeOrders");

export default async function ChangeOrdersPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("finance.view");
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const rows = await listChangeOrders(ctx, id);
  return (
    <ChangeOrdersList
      projectId={id}
      rows={rows}
      canManage={can(ctx, "changeOrder.manage")}
      closed={isEnded(p.status) || p.status === "HANDED_OVER"}
    />
  );
}
