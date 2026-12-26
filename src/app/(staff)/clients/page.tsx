import { ExportButton } from "@/components/shells/export-button";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { listRegions } from "@/modules/catalog/repo";
import { PipelineScreen } from "@/modules/crm/components/pipeline-screen";
import { listClients, pipelineBoard, staffOptions } from "@/modules/crm/repo";
import { clientFilter } from "@/modules/crm/schema";

export const generateMetadata = titleFrom("crm", "title");

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("client.view");
  const t = await getTranslations("crm");
  const f = clientFilter.parse(await searchParams);
  const [board, table, staff, regions] = await Promise.all([
    f.view === "board" ? pipelineBoard(ctx, f) : Promise.resolve(null),
    f.view === "table" ? listClients(ctx, f) : Promise.resolve(null),
    staffOptions(ctx),
    can(ctx, "catalog.view") ? listRegions(ctx) : Promise.resolve([]),
  ]);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <ExportButton
            kind="clients"
            params={{
              q: f.q,
              stage: f.stage,
              source: f.source,
              ownerUserId: f.ownerUserId,
              overdue: f.overdue ? "true" : undefined,
            }}
          />
        }
      />
      <PipelineScreen
        view={f.view}
        board={board}
        table={table}
        page={f.page}
        regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
        staff={staff.map((u) => ({ id: u.id, name: u.name }))}
        canManage={can(ctx, "client.manage")}
      />
    </>
  );
}
