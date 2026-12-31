/** The client's purchases of an estimate: papers, payments, and what each line of the estimate got from them. */
import "server-only";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { D, purchaseBalance, signedMoney, sum, ZERO } from "@/lib/money";
import { dateOnly } from "@/lib/time";
import { openKeys } from "./service";

export async function getPurchases(ctx: Ctx, input: { estimateId: string; versionId: string }) {
  assertCan(ctx, "estimate.view");
  const [papers, lines, lineOptions] = await Promise.all([
    db.clientPurchase.findMany({
      where: { estimateId: input.estimateId },
      orderBy: [{ date: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      include: {
        lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
        payments: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
        asset: { select: { id: true, fileName: true, mime: true } },
      },
    }),
    db.estimateLine.findMany({
      where: { versionId: input.versionId },
      orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }, { id: "asc" }],
      select: {
        id: true,
        lineKey: true,
        descriptionSnapshotAr: true,
        clientMaterialsCost: true,
        section: { select: { titleAr: true } },
      },
    }),
    openKeys(db, input.estimateId),
  ]);
  const known = new Set(lines.map((l) => l.lineKey ?? l.id));
  const counted = papers.filter((p) => p.state === "COUNTED");
  const signed = (p: (typeof papers)[number]) => signedMoney(p.netTotal, p.kind === "RETURN" ? -1 : 1);
  const paidOf = (p: (typeof papers)[number]) => sum(p.payments.map((x) => x.amount));
  // money the client got back for a return is not money he paid
  const paid = sum(counted.map((p) => signedMoney(paidOf(p), p.kind === "RETURN" ? -1 : 1)));
  const net = sum(counted.map(signed));
  const loose = sum(
    counted.flatMap((p) =>
      p.lines
        .filter((l) => !l.lineKey || !known.has(l.lineKey))
        .map((l) => signedMoney(l.netAmount, p.kind === "RETURN" ? -1 : 1)),
    ),
  );
  const noLines = sum(counted.filter((p) => p.lines.length === 0).map(signed));
  return {
    canEdit: can(ctx, "estimate.edit"),
    papers: papers.map((p) => {
      const b = purchaseBalance(p.netTotal, paidOf(p));
      return {
        id: p.id,
        kind: p.kind,
        state: p.state,
        supplierName: p.supplierName,
        number: p.number,
        date: p.date ? dateOnly(p.date) : null,
        linesTotal: p.linesTotal.toFixed(2),
        netTotal: p.netTotal.toFixed(2),
        note: p.note,
        seen: p.updatedAt.toISOString(),
        paid: paidOf(p).toFixed(2),
        open: b.open.toFixed(2),
        over: b.over.toFixed(2),
        payState: (b.over.gt(0) ? "over" : b.open.isZero() ? "paid" : paidOf(p).isZero() ? "unpaid" : "partial") as
          "over" | "paid" | "unpaid" | "partial",
        asset: p.asset
          ? { id: p.asset.id, name: p.asset.fileName ?? "", image: p.asset.mime.startsWith("image/") }
          : null,
        lines: p.lines.map((l) => ({
          id: l.id,
          code: l.code,
          descriptionAr: l.descriptionAr,
          unitCode: l.unitCode,
          qty: l.qty.toString(),
          unitPrice: l.unitPrice.toString(),
          amount: l.amount.toFixed(2),
          netAmount: l.netAmount.toFixed(2),
          lineKey: l.lineKey,
        })),
        payments: p.payments.map((x) => ({
          id: x.id,
          date: dateOnly(x.date),
          amount: x.amount.toFixed(2),
          method: x.method,
          reference: x.reference,
          note: x.note,
        })),
      };
    }),
    /** Lines a paper can be for: the newest version's. */
    lineOptions,
    byLine: lines
      .filter((l) => D(l.clientMaterialsCost).gt(0))
      .map((l) => ({
        id: l.id,
        label: l.descriptionSnapshotAr,
        section: l.section.titleAr,
        value: l.clientMaterialsCost.toFixed(2),
      })),
    totals: {
      net: net.toFixed(2),
      paid: paid.toFixed(2),
      open: sum(
        counted.filter((p) => p.kind !== "RETURN").map((p) => purchaseBalance(p.netTotal, paidOf(p)).open),
      ).toFixed(2),
      /** Counted, but on no line of this version. */
      unassigned: sum([loose, noLines, ZERO]).toFixed(2),
      documents: papers.length,
    },
  };
}
export type PurchasesDto = Awaited<ReturnType<typeof getPurchases>>;
