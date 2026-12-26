/**
 * Arabic-tolerant search on plain text columns for list pages: Prisma's `contains` compares letters exactly, so
 * "احمد" would miss "أحمد". `idsMatching` returns the ids to use in a scoped Prisma query (`where: { id: { in } }`);
 * the caller's own `where` (scope, status, …) still applies, so this never widens what a user may see.
 */
import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { arabicPattern, escapeLike } from "@/lib/arabic";
import { db, type Tx } from "@/lib/db";
import { toLatinDigits } from "@/lib/digits";

/** Tables and columns that may be searched (identifiers can't be bound parameters, so they come from this list only). */
const SEARCHABLE = {
  Client: ["name", "code", "phone"],
  Project: ["name", "code"],
  Estimate: ["title", "number"],
  Quotation: ["number"],
  Supplier: ["name", "phone"],
  Contractor: ["name", "phone"],
  user: ["name", "username", "phone"], // employees too: their name is on the account
} as const;
export type SearchTable = keyof typeof SEARCHABLE;

/** A generous cap: the caller's scope is applied after this, so a small one could hide rows the user may see. */
const CAP = 5000;

export async function idsMatching(table: SearchTable, q: string, client: Tx | typeof db = db): Promise<string[]> {
  const text = toLatinDigits(q).trim().slice(0, 80);
  if (!text) return [];
  const re = arabicPattern(text);
  const like = `%${escapeLike(text)}%`;
  const cond = Prisma.join(
    SEARCHABLE[table].map((c) =>
      c === "name" || c === "title"
        ? Prisma.sql`${Prisma.raw(`"${c}"`)} ~* ${re}`
        : Prisma.sql`${Prisma.raw(`"${c}"`)} ILIKE ${like}`,
    ),
    " OR ",
  );
  const rows = await client.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT "id" FROM ${Prisma.raw(`"${table}"`)} WHERE ${cond} LIMIT ${CAP}`,
  );
  return rows.map((r) => r.id);
}
