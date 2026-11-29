import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { projectFor } from "@/modules/projects/cached";
import { ChangeOrdersList } from "@/modules/projects/components/change-orders";
import { listChangeOrders } from "@/modules/projects/work-repo";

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
      closed={p.status === "CLOSED" || p.status === "HANDED_OVER"}
    />
  );
}
