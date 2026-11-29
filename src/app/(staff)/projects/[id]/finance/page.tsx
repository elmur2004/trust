import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { ProjectFinance } from "@/modules/finance/components/project-finance";
import { projectFinance } from "@/modules/finance/repo";
import { projectFor } from "@/modules/projects/cached";

export default async function ProjectFinancePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("finance.view");
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const data = await projectFinance(ctx, p.id);
  return <ProjectFinance projectId={p.id} data={data} canManage={can(ctx, "finance.manage")} />;
}
