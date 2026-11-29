import { db } from "@/lib/db";
import { notifyRoles } from "@/modules/notifications/service";
import type { Handler } from "../registry";

/**
 * backup.verify (daily 09:00): the owner is told when the last good nightly backup is older than 26 h or the last
 * good weekly restore check is older than 8 days (the backup container records both in "BackupRun").
 */
export const backupVerify: Handler<"backup.verify"> = async () => {
  const now = Date.now();
  const [nightly, verify] = await Promise.all([
    db.backupRun.findFirst({
      where: { kind: "NIGHTLY", ok: true },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    }),
    db.backupRun.findFirst({
      where: { kind: "VERIFY", ok: true },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    }),
  ]);
  const problems: string[] = [];
  if (!nightly || now - nightly.startedAt.getTime() > 26 * 3_600_000)
    problems.push("مفيش نسخة احتياطية سليمة من أكتر من يوم");
  if (!verify || now - verify.startedAt.getTime() > 8 * 86_400_000)
    problems.push("مفيش تجربة استرجاع سليمة من أكتر من أسبوع");
  if (!problems.length) return;
  await db.$transaction((tx) =>
    notifyRoles(tx, ["OWNER"], {
      type: "system.backup",
      title: "تنبيه النسخ الاحتياطي",
      body: problems.join(" · "),
      url: "/settings",
    }),
  );
  console.warn("[backup.verify]", problems);
};
