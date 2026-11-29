/**
 * Selfie retention (docs/modules/10-chat-media.md "Retention"): after `media.selfieRetentionMonths` the file and
 * thumbnail are deleted and `purgedAt` is set; the row stays as attendance evidence (the route answers 410).
 */
import "server-only";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { getSettings } from "@/modules/settings/service";

export async function purgeOldSelfies(now = new Date(), batch = 500) {
  const s = await getSettings(db, ["media.selfieRetentionMonths"]);
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - Number(s["media.selfieRetentionMonths"]));
  const rows = await db.mediaAsset.findMany({
    where: { kind: "SELFIE", purgedAt: null, createdAt: { lt: cutoff } },
    select: { id: true, storageKey: true, thumbKey: true },
    orderBy: { createdAt: "asc" },
    take: batch,
  });
  let purged = 0;
  for (const m of rows) {
    const n = await db.mediaAsset.updateMany({ where: { id: m.id, purgedAt: null }, data: { purgedAt: now } });
    if (n.count === 0) continue;
    await Promise.allSettled([storage.remove(m.storageKey), ...(m.thumbKey ? [storage.remove(m.thumbKey)] : [])]);
    purged += 1;
  }
  return { purged };
}
