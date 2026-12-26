/** Row locks shared by the item form, the bulk raise of fixed prices and the import. */
import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";

/** Locks the items until commit, in id order so two writers can't deadlock. */
export async function lockItems(tx: Tx, ids: string[]) {
  if (!ids.length) return;
  await tx.$queryRaw`SELECT "id" FROM "CatalogItem" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;
}
