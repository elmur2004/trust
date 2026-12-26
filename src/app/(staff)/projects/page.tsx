import { ExportButton } from "@/components/shells/export-button";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/trust/page-header";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ProjectsList } from "@/modules/projects/components/projects-list";
import { acceptedVersionOptions, clientOptionsForProjects, listProjects } from "@/modules/projects/repo";
import { PROJECT_STATUSES } from "@/modules/projects/status";

export const generateMetadata = titleFrom("projects", "title");

const filter = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(PROJECT_STATUSES).optional().catch(undefined),
  from: z.string().max(64).optional().catch(undefined),
});

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("project.view", LIST);
  const t = await getTranslations("projects");
  const f = filter.parse(await searchParams);
  const canCreate = can(ctx, "project.manage");
  const [rows, versions, clients] = await Promise.all([
    listProjects(ctx, f),
    canCreate ? acceptedVersionOptions(ctx) : Promise.resolve([]),
    canCreate ? clientOptionsForProjects(ctx) : Promise.resolve([]),
  ]);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={<ExportButton kind="projects" params={{ q: f.q, status: f.status }} />}
      />
      <ProjectsList
        rows={rows}
        canCreate={canCreate}
        versions={versions}
        clients={clients}
        fromVersion={versions.some((v) => v.versionId === f.from) ? f.from : undefined}
      />
    </>
  );
}
