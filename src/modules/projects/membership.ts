/**
 * The client is on their project: their portal account is a CLIENT member of every project of theirs that was not
 * cancelled (without the membership the portal shows nothing). Called when a project is created and when a portal
 * account is created or re-activated.
 */
import "server-only";
import type { Role } from "@/lib/auth/permissions";
import type { Tx } from "@/lib/db";
import { Conflict } from "@/lib/errors";
import { ENDED_STATUSES } from "./status";

/** Idempotent. The client row is locked so a project and an account created at the same moment still find each other. */
export async function syncClientMembership(tx: Tx, clientId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ portalUserId: string | null }[]>`
    SELECT "portalUserId" FROM "Client" WHERE "id" = ${clientId} FOR NO KEY UPDATE`;
  const userId = rows[0]?.portalUserId;
  if (!userId) return;
  const projects = await tx.project.findMany({
    where: { clientId, status: { not: "CANCELLED" } },
    select: { id: true },
  });
  await tx.projectMember.createMany({
    data: projects.map((p) => ({ projectId: p.id, userId, role: "CLIENT" as const })),
    skipDuplicates: true,
  });
}

/**
 * A person whose role changes leaves the running sites they were on as an engineer or a storekeeper: their access and
 * the site's team would no longer agree. Refused, as removing them from the site is, while they are the only engineer
 * of an active one. Ended projects keep their team as it was.
 */
export async function leaveSitesOfOldRole(tx: Tx, userId: string, role: Role): Promise<string[]> {
  const rows = await tx.projectMember.findMany({
    where: {
      userId,
      role: { in: (["SITE_ENGINEER", "STOREKEEPER"] as const).filter((r) => r !== role) },
      project: { status: { notIn: [...ENDED_STATUSES] } },
    },
    orderBy: { projectId: "asc" },
    select: { projectId: true, role: true },
  });
  for (const m of rows) {
    // the same lock removing a member takes: two changes can't both leave the site without an engineer
    const [p] = await tx.$queryRaw<{ status: string }[]>`
      SELECT "status"::text AS "status" FROM "Project" WHERE "id" = ${m.projectId} FOR UPDATE`;
    if (m.role !== "SITE_ENGINEER" || p?.status !== "ACTIVE") continue;
    const others = await tx.projectMember.count({
      where: { projectId: m.projectId, role: "SITE_ENGINEER", NOT: { userId } },
    });
    if (others === 0)
      throw Conflict("ROLE_LAST_ENGINEER", "ده المهندس الوحيد على موقع شغال؛ عيّن مهندس تاني الأول", {
        projectId: m.projectId,
      });
  }
  const left = rows.map((m) => m.projectId);
  if (left.length) await tx.projectMember.deleteMany({ where: { userId, projectId: { in: left } } });
  return left;
}
