/**
 * What the client and the manager hear about the portal closing and opening. The client's words never mention the
 * accountant's temporary access ("سماح مؤقت" stays hidden): the portal just closed or opened.
 */
import "server-only";
import type { Tx } from "@/lib/db";
import { notifyRoles, notifyUsers } from "@/modules/notifications/service";

export async function notifyPortal(
  tx: Tx,
  actorId: string,
  projectId: string,
  change: "locked" | "unlocked",
  opts: { client?: boolean; staffTitle?: string } = {},
) {
  const p = await tx.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      name: true,
      client: { select: { portalUserId: true } },
      members: { where: { role: "CLIENT" }, select: { userId: true } },
    },
  });
  const locked = change === "locked";
  if (opts.client !== false)
    await notifyUsers(tx, [...p.members.map((m) => m.userId), p.client.portalUserId ?? ""], {
      type: `portal.${change}`,
      title: locked ? "متابعة المشروع متوقفة لحد سداد المستحق" : "متابعة المشروع اتفتحت",
      body: p.name,
      url: `/projects/${projectId}`,
    });
  await notifyRoles(
    tx,
    ["MANAGER"],
    {
      type: `portal.${change}`,
      title: opts.staffTitle ?? (locked ? "اتقفلت بوابة العميل" : "اتفتحت بوابة العميل"),
      body: p.name,
      url: `/projects/${projectId}/finance`,
    },
    { exceptUserId: actorId },
  );
}
