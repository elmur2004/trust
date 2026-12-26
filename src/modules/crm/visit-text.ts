/** How a visit is said in words, and the notes written for whoever goes. */
import type { Tx } from "@/lib/db";
import { BUSINESS_TZ } from "@/lib/time";

/** "الأربعاء، 6 يناير، 10:00 ص" in Cairo, Latin digits: for notifications and the timeline (never an ISO string). */
export const visitWhen = (at: Date) =>
  new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZone: BUSINESS_TZ,
  }).format(at);

/**
 * visitId → the latest notes for the engineer. A visit row has no notes column: they are kept on the append-only
 * timeline entries of the visit ("visit", "visit_changed"), the newest one that carries them wins.
 */
export async function visitNotes(client: Pick<Tx, "clientActivity">, clientId: string | string[]) {
  const rows = await client.clientActivity.findMany({
    where: {
      clientId: { in: [clientId].flat() },
      type: { in: ["visit", "visit_changed"] },
    },
    orderBy: [{ at: "asc" }, { id: "asc" }],
    select: { data: true },
  });
  const out = new Map<string, string>();
  for (const r of rows) {
    const d = r.data as { visitId?: string; notes?: string } | null;
    if (d?.visitId && typeof d.notes === "string") out.set(d.visitId, d.notes);
  }
  return out;
}
