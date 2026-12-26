import { notFound } from "next/navigation";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { listCategories, listContractors, listRegions, listSuppliers, listUnits } from "@/modules/catalog/repo";
import { EstimateEditor } from "@/modules/estimates/components/editor/estimate-editor";
import { getEditor, versionIdFor } from "@/modules/estimates/repo";
import { getDrift } from "@/modules/estimates/service";
import { db } from "@/lib/db";
import { projectOfVersion } from "@/modules/projects/repo";
import { getSettings } from "@/modules/settings/service";

export const generateMetadata = titleFrom("estimates", "editor.title");

export default async function EstimateEditorPage({ params }: { params: Promise<{ id: string; n: string }> }) {
  const ctx = await requirePermission("estimate.view");
  const { id, n } = await params;
  const versionNo = Number(n);
  if (!Number.isInteger(versionNo) || versionNo < 1) notFound();
  const versionId = await versionIdFor(ctx, id, versionNo);
  if (!versionId) notFound();
  const editor = await getEditor(ctx, versionId);
  if (!editor) notFound();
  const canEdit = can(ctx, "estimate.edit");
  const catalog = can(ctx, "catalog.view");
  const settings = await getSettings(db, ["estimate.materialsNote", "estimate.defaultPdfVariant"]);
  const [drift, contractors, suppliers, units, categories, regions, project] = await Promise.all([
    canEdit ? getDrift(ctx, versionId) : Promise.resolve([]),
    catalog && editor.internal ? listContractors(ctx) : Promise.resolve([]),
    catalog && canEdit ? listSuppliers(ctx) : Promise.resolve([]),
    catalog ? listUnits(ctx) : Promise.resolve([]),
    catalog ? listCategories(ctx) : Promise.resolve([]),
    catalog && canEdit ? listRegions(ctx) : Promise.resolve([]),
    editor.version.status === "ACCEPTED" ? projectOfVersion(ctx, versionId) : Promise.resolve(null),
  ]);
  return (
    <EstimateEditor
      initial={editor}
      drift={drift}
      perms={{
        edit: canEdit,
        send: can(ctx, "estimate.send"),
        decide: can(ctx, "estimate.recordClientDecision"),
        createProject: can(ctx, "project.manage"),
        createClient: can(ctx, "client.manage"),
      }}
      project={project}
      contractors={contractors.map((c) => ({ id: c.id, name: c.name }))}
      suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
      regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
      units={units.map((u) => ({ code: u.code, nameAr: u.nameAr }))}
      categories={categories.map((c) => ({ id: c.id, nameAr: c.nameAr, parentId: c.parentId }))}
      materialsNote={String(settings["estimate.materialsNote"] ?? "")}
      defaultPdf={String(settings["estimate.defaultPdfVariant"])}
    />
  );
}
