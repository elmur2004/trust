/**
 * Progress per estimate line (phase 6 Q5): Σ done quantity of DONE tasks in ACCEPTED reports ÷ the line's quantity,
 * capped at 100 %. The same formula as the portal's overall figure.
 */
import "server-only";
import { assertCan, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { itemProgressPct } from "@/lib/money";
import { unitNamer } from "@/modules/catalog/units";

/** Percentage per line id of a project; a line nobody worked on is 0, a line without a quantity is null. */
export async function lineProgressPct(projectId: string, lines: { id: string; qty: { toString(): string } }[]) {
  const done = await db.task.groupBy({
    by: ["estimateLineId"],
    where: { projectId, status: "DONE", estimateLineId: { not: null }, dailyReport: { status: "ACCEPTED" } },
    _sum: { doneQty: true },
  });
  const byLine = new Map(done.map((d) => [d.estimateLineId, d._sum.doneQty]));
  return new Map(
    lines.map((l) => {
      const q = byLine.get(l.id);
      return [l.id, itemProgressPct(q ? [q.toString()] : [], l.qty.toString())?.toString() ?? null] as const;
    }),
  );
}

/** The accepted estimate's lines with their progress, for the staff task tab (quantities only, no money). */
export async function lineProgress(ctx: Ctx, projectId: string) {
  assertCan(ctx, "task.view", { projectId });
  const p = await db.project.findFirst({
    where: { id: projectId, ...scopedProjectWhere(ctx) },
    select: { acceptedVersionId: true },
  });
  if (!p?.acceptedVersionId) return [];
  const lines = await db.estimateLine.findMany({
    where: { versionId: p.acceptedVersionId },
    select: { id: true, descriptionSnapshotAr: true, qty: true, unitSnapshot: true },
    orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }],
  });
  const pct = await lineProgressPct(projectId, lines);
  const unit = await unitNamer();
  return lines.map((l) => ({
    id: l.id,
    description: l.descriptionSnapshotAr,
    qty: l.qty.toString(),
    unit: unit(l.unitSnapshot),
    progress: pct.get(l.id) ?? null,
  }));
}
