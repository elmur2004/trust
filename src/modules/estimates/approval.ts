/** ESTIMATE_VERSION approvals: the manager (or owner) approves a version in review before it can be sent. */
import { registerApproval } from "@/modules/approvals/registry";
import { Conflict } from "@/lib/errors";
import type { Tx } from "@/lib/db";
import { lockEstimateOf, reopen } from "./service";

async function lockedStatus(tx: Tx, versionId: string) {
  const rows = await tx.$queryRaw<{ status: string; estimateId: string; versionNo: number }[]>`
    SELECT "status"::text AS "status", "estimateId", "versionNo" FROM "EstimateVersion" WHERE "id" = ${versionId} FOR UPDATE`;
  return rows[0];
}

registerApproval("ESTIMATE_VERSION", {
  steps: [{ role: "MANAGER" }],
  permission: "estimate.approve",
  href: (req) => {
    const d = (req.data ?? {}) as { estimateId?: string; versionNo?: number };
    return d.estimateId ? `/estimates/${d.estimateId}/v/${d.versionNo ?? 1}` : "/estimates";
  },
  onApproved: async (tx, _ctx, req) => {
    const v = await lockedStatus(tx, req.subjectId);
    if (v?.status !== "IN_REVIEW") throw Conflict("NOT_IN_REVIEW", "المقايسة مش في المراجعة");
    await tx.estimateVersion.update({ where: { id: req.subjectId }, data: { status: "APPROVED_INTERNAL" } });
  },
  onRejected: async (tx, _ctx, req) => {
    await lockEstimateOf(tx, req.subjectId);
    const v = await lockedStatus(tx, req.subjectId);
    if (v?.status !== "IN_REVIEW") throw Conflict("NOT_IN_REVIEW", "المقايسة مش في المراجعة");
    await reopen(tx, req.subjectId);
  },
});
