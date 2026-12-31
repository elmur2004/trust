/** What the client bought, counted per estimate line. */
import "server-only";
import type { Tx } from "@/lib/db";
import { clampMoneyAtZero, D, sum, ZERO, type Decimal } from "@/lib/money";

/** Net value of the counted papers per estimate line key: invoices and booking deposits, less what was returned. */
export async function materialsByLine(tx: Tx, estimateId: string): Promise<Map<string, Decimal>> {
  const lines = await tx.clientPurchaseLine.findMany({
    where: { lineKey: { not: null }, purchase: { estimateId, state: "COUNTED" } },
    select: { lineKey: true, netAmount: true, purchase: { select: { kind: true } } },
  });
  const out = new Map<string, Decimal>();
  for (const l of lines) {
    const signed = l.purchase.kind === "RETURN" ? l.netAmount.negated() : l.netAmount;
    out.set(l.lineKey!, sum([out.get(l.lineKey!) ?? ZERO, D(signed)]));
  }
  return out;
}

/**
 * Brings a draft's "client materials" up to date with the register. The line remembers that its value came from papers
 * (`clientMaterialsFromPapers`), so a paper moved, deleted or set aside while no draft was open leaves nothing behind
 * in the next one. A line no paper mentions keeps the value typed for it.
 */
export async function syncClientMaterials(tx: Tx, versionId: string) {
  const v = await tx.estimateVersion.findUniqueOrThrow({ where: { id: versionId }, select: { estimateId: true } });
  const bought = await materialsByLine(tx, v.estimateId);
  const keys = [...bought.keys()];
  const lines = await tx.estimateLine.findMany({
    where: {
      versionId,
      OR: [{ clientMaterialsFromPapers: true }, { lineKey: { in: keys } }, { lineKey: null, id: { in: keys } }],
    },
    orderBy: { id: "asc" },
    select: { id: true, lineKey: true, clientMaterialsCost: true, clientMaterialsFromPapers: true },
  });
  let changed = 0;
  for (const l of lines) {
    const net = bought.get(l.lineKey ?? l.id);
    // more returned than bought on one line: its materials cost nothing, not less
    const value = clampMoneyAtZero(net ?? ZERO);
    const fromPapers = net !== undefined;
    if (value.eq(l.clientMaterialsCost) && fromPapers === l.clientMaterialsFromPapers) continue;
    await tx.estimateLine.update({
      where: { id: l.id },
      data: { clientMaterialsCost: value, clientMaterialsFromPapers: fromPapers },
    });
    changed++;
  }
  return changed;
}
