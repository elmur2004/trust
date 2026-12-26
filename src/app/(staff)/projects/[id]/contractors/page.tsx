import { ExportButton } from "@/components/shells/export-button";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { projectFor } from "@/modules/projects/cached";
import { ContractorsTab } from "@/modules/projects/components/team-and-contractors";
import { contractorOptions, projectContractors } from "@/modules/projects/work-repo";
import { isEnded } from "@/modules/projects/status";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "projectContractors");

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
    <>
      {can(ctx, "finance.view") ? (
        <div className="mb-4 flex justify-end">
          <ExportButton kind="contractor-payments" params={{ projectId: id }} />
        </div>
      ) : null}
      <ContractorsTab
        projectId={id}
        data={data}
        options={options}
        canAssign={canAssign}
        canPay={can(ctx, "contractor.pay")}
        showPaid={can(ctx, "finance.view")}
        closed={isEnded(p.status)}
      />
    </>
  );
}
