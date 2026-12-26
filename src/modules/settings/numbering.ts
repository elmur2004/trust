/** The numbering formats, read-only (docs/modules/11 "Settings"): how each document is numbered and the last one used. */
import "server-only";
import { can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden } from "@/lib/errors";
import { todayCairo } from "@/lib/time";

export const NUMBERED = ["client", "estimate", "quotation", "invoice", "project"] as const;
export type Numbered = (typeof NUMBERED)[number];
const PREFIX: Record<Numbered, { key: string; prefix: string }> = {
  client: { key: "CLIENT", prefix: "CL" },
  estimate: { key: "ESTIMATE", prefix: "EST" },
  quotation: { key: "QUOTATION", prefix: "QUO" },
  invoice: { key: "INVOICE", prefix: "INV" },
  project: { key: "PROJECT", prefix: "PRJ" },
};

export async function numberingFormats(ctx: Ctx) {
  if (!can(ctx, "settings.manage") && !can(ctx, "settings.money")) throw Forbidden();
  const year = todayCairo().slice(0, 4);
  const rows = await db.sequence.findMany({
    where: { OR: NUMBERED.map((k) => ({ key: { startsWith: `${PREFIX[k].key}-` } })) },
  });
  return NUMBERED.map((kind) => {
    const { key, prefix } = PREFIX[kind];
    // the newest year that issued a number
    const used = rows.filter((r) => r.key.startsWith(`${key}-`)).sort((a, b) => b.key.localeCompare(a.key))[0];
    return {
      kind,
      format: `${prefix}-${year}-0001`,
      last: used ? `${used.prefix}${String(used.nextValue - 1).padStart(used.padding, "0")}` : null,
    };
  });
}
