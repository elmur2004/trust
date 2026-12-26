import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { projectFor } from "@/modules/projects/cached";
import { ProjectOverview } from "@/modules/projects/components/project-overview";
import { acceptedVersionOptions, regionOptions } from "@/modules/projects/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "project");

export default async function ProjectOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("project.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const canManage = can(ctx, "project.manage");
  const [regions, versions] = await Promise.all([
    canManage ? regionOptions() : Promise.resolve([]),
    canManage && !p.estimate ? acceptedVersionOptions(ctx) : Promise.resolve([]),
  ]);
  return <ProjectOverview p={p} canManage={canManage} regions={regions} versions={versions} />;
}
