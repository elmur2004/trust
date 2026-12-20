/**
 * Unit names for display. Snapshots keep the unit's code ("m2") so history never changes with the catalog; people read
 * the Arabic name ("م²"). An unknown code (a free change-order line) is shown as it was typed.
 */
import "server-only";
import { db } from "@/lib/db";

export async function unitNamer(): Promise<(code: string) => string> {
  const names = new Map(
    (await db.unit.findMany({ select: { code: true, nameAr: true } })).map((u) => [u.code, u.nameAr]),
  );
  return (code) => names.get(code) ?? code;
}
