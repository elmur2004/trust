/**
 * Supplier bills (فواتير الموردين) through the real service: one bill from the supplier of a site delivery, a little
 * dearer than what was posted, with part of it left for transport. The other deliveries stay without a bill.
 * Idempotent: skipped when any bill exists.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../src/generated/prisma/client";
import { D, round2 } from "../src/lib/money";
import { todayCairo } from "../src/lib/time";
import { recordBill } from "../src/modules/inventory/bills/service";

export async function seedBills(db: PrismaClient) {
  if ((await db.purchaseInvoice.count()) > 0) return { seeded: false };
  const receipt = await db.stockMovement.findFirst({
    where: { type: "RECEIPT", status: "POSTED", supplierId: { not: null }, reversedBy: { is: null } },
    orderBy: { occurredAt: "asc" },
    select: { id: true, supplierId: true, totalCost: true },
  });
  if (!receipt?.supplierId) return { seeded: false };
  const accountant = await db.user.findUniqueOrThrow({ where: { username: "ahmed.acc" }, select: { id: true } });
  const posted = D(receipt.totalCost ?? "0");
  const amount = posted.gt(0) ? round2(posted.times("1.05")) : D("1500");
  await recordBill(
    { userId: accountant.id, role: "ACCOUNTANT" },
    {
      supplierId: receipt.supplierId,
      number: "1042",
      date: todayCairo(),
      total: amount.plus("250").toFixed(2),
      note: "منها 250 جنيه نقل",
      clientMutationId: randomUUID(),
      lines: [{ movementId: receipt.id, amount: amount.toFixed(2) }],
    },
  );
  return { seeded: true };
}
