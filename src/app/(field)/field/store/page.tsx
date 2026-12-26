import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { FieldStore, type StoreSection } from "@/modules/inventory/components/field-store";
import { listProjects } from "@/modules/projects/repo";
import { isEnded } from "@/modules/projects/status";

export const generateMetadata = titleFrom("fieldStore", "title");

/** `?project=` picks the site and `?tab=` the section (notification links use both). */
export default async function FieldStorePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("stock.view", LIST);
  const { project, tab } = await searchParams;
  const projects = (await listProjects(ctx)).filter((p) => !isEnded(p.status));
  const section: StoreSection = tab === "requests" || tab === "movements" ? tab : "store";
  return (
    <FieldStore
      // a notification opened while the page is showing another site or section starts from what it names
      key={`${project ?? ""}:${tab ?? ""}`}
      projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code, status: p.status }))}
      canTransfer={can(ctx, "stock.transfer")}
      initialProject={project}
      initialSection={section}
    />
  );
}
