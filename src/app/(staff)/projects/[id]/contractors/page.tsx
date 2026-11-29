import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { projectFor } from "@/modules/projects/cached";
import { ContractorsTab } from "@/modules/projects/components/team-and-contractors";
import { contractorOptions, projectContractors } from "@/modules/projects/work-repo";

export default async function ProjectContractorsPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("project.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const canAssign = can(ctx, "contractor.assign");
  const [data, options] = await Promise.all([
    projectContractors(ctx, id),
    canAssign ? contractorOptions(ctx) : Promise.resolve([]),
  ]);
  return (
    <ContractorsTab
      projectId={id}
      data={data}
      options={options}
      canAssign={canAssign}
      canPay={can(ctx, "contractor.pay")}
      showPaid={can(ctx, "finance.view")}
      closed={p.status === "CLOSED"}
    />
  );
}
