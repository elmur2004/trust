/**
 * Task and report notifications. Some are only for the bell: a row written with `pushedAt` already set is never
 * picked up by the push worker (the user's own preferences still apply to the rest).
 */
import "server-only";
import type { Tx } from "@/lib/db";
import { addDays, dmy, todayCairo } from "@/lib/time";

export async function notify(
  tx: Tx,
  userIds: string[],
  n: { type: string; title: string; body: string; url: string },
  { push }: { push: boolean },
) {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  const pushedAt = push ? null : new Date();
  await tx.notification.createMany({ data: ids.map((userId) => ({ userId, ...n, pushedAt })) });
}

/** "You have a new task" / "your task moved". Pushed only when it is due today or tomorrow. */
export async function tellAssignee(
  tx: Tx,
  actorId: string,
  t: { projectId: string; assigneeId: string; workDate: string; title: string },
  kind: "assigned" | "moved",
) {
  if (t.assigneeId === actorId) return;
  const p = await tx.project.findUniqueOrThrow({ where: { id: t.projectId }, select: { name: true } });
  const today = todayCairo();
  await notify(
    tx,
    [t.assigneeId],
    {
      type: `task.${kind}`,
      title: kind === "assigned" ? "تاسك جديد ليك" : "تاسك ليك اتنقل",
      body: `${t.title} — ${p.name} · ${dmy(t.workDate)}`,
      url: `/projects/${t.projectId}/tasks`,
    },
    { push: t.workDate === today || t.workDate === addDays(today, 1) },
  );
}
