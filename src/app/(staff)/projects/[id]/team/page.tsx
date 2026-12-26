import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { projectFor } from "@/modules/projects/cached";
import { TeamTab } from "@/modules/projects/components/team-and-contractors";
import { teamCandidates } from "@/modules/projects/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "projectTeam");

export default async function ProjectTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("project.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const canManage = can(ctx, "project.members");
  const candidates = canManage ? await teamCandidates(ctx, id) : [];
  return <TeamTab p={p} candidates={candidates} canManage={canManage} />;
}
