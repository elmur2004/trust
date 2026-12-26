/**
 * Global search (Ctrl+K): clients, projects, estimates, quotations, catalog items, materials, suppliers and
 * employees — each source only when the user may see it, through the same scoping as its list page, and only when
 * the role can open the page the result links to. Results carry names and codes only (no money, no internal data).
 * Arabic spellings people type interchangeably match each other (أ/إ/آ/ا، ة/ه، ى/ي).
 */
import "server-only";
import { can, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { arabicPattern, escapeLike, normalizeArabic } from "@/lib/arabic";
import { idsMatching } from "@/lib/arabic-search";
import { canOpenPath } from "@/lib/auth/routing";
import { toLatinDigits } from "@/lib/digits";

export type SearchHit = {
  kind: "client" | "project" | "estimate" | "quotation" | "item" | "material" | "supplier" | "employee";
  id: string;
  title: string;
  sub: string | null;
  href: string;
};

export { arabicPattern };

export async function globalSearch(ctx: Ctx, raw: string): Promise<SearchHit[]> {
  const q = toLatinDigits(raw).trim().slice(0, 60);
  if (q.length < 2 || ctx.role === "CLIENT") return [];
  const re = arabicPattern(q);
  const like = `%${escapeLike(q)}%`; // LIKE wildcards in the query are literal
  const out: SearchHit[] = [];
  const tasks: Promise<void>[] = [];
  if (can(ctx, "client.view", LIST))
    tasks.push(
      db.$queryRaw<{ id: string; code: string; name: string }[]>`
        SELECT "id", "code", "name" FROM "Client"
        WHERE "name" ~* ${re} OR "code" ILIKE ${like} OR "phone" LIKE ${like}
        ORDER BY "name" LIMIT 5`.then((rows) =>
        rows.forEach((r) =>
          out.push({ kind: "client", id: r.id, title: r.name, sub: r.code, href: `/clients/${r.id}` }),
        ),
      ),
    );
  if (can(ctx, "project.view", LIST))
    tasks.push(
      db.project
        .findMany({
          where: {
            AND: [scopedProjectWhere(ctx), { id: { in: await projectIdsMatching(re, like) } }],
          },
          orderBy: { code: "asc" },
          take: 5,
          select: { id: true, code: true, name: true },
        })
        .then((rows) =>
          rows.forEach((r) =>
            out.push({ kind: "project", id: r.id, title: r.name, sub: r.code, href: `/projects/${r.id}` }),
          ),
        ),
    );
  if (can(ctx, "estimate.view"))
    tasks.push(
      db.$queryRaw<{ id: string; number: string | null; title: string }[]>`
        SELECT "id", "number", "title" FROM "Estimate"
        WHERE "kind" = 'ESTIMATE' AND ("title" ~* ${re} OR "number" ILIKE ${like})
        ORDER BY "createdAt" DESC LIMIT 5`.then((rows) =>
        rows.forEach((r) =>
          out.push({ kind: "estimate", id: r.id, title: r.title, sub: r.number, href: `/estimates/${r.id}` }),
        ),
      ),
    );
  if (can(ctx, "catalog.view"))
    tasks.push(
      db.$queryRaw<{ id: string; code: string | null; nameAr: string }[]>`
        SELECT "id", "code", "nameAr" FROM "CatalogItem"
        WHERE "isActive" AND "searchKey" LIKE ${`%${escapeLike(normalizeArabic(q))}%`}
        ORDER BY "nameAr" LIMIT 5`.then((rows) =>
        rows.forEach((r) =>
          out.push({
            kind: "item",
            id: r.id,
            title: r.nameAr,
            sub: r.code,
            href: `/catalog/items?q=${encodeURIComponent(r.code ?? r.nameAr)}`,
          }),
        ),
      ),
    );
  const key = `%${escapeLike(normalizeArabic(q))}%`;
  if (can(ctx, "quotation.manage"))
    tasks.push(
      Promise.all([idsMatching("Quotation", q), idsMatching("Client", q)]).then(async ([ids, clientIds]) => {
        const rows = await db.quotation.findMany({
          where: { OR: [{ id: { in: ids } }, { clientId: { in: clientIds } }] },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, number: true, client: { select: { name: true } } },
        });
        rows.forEach((r) =>
          out.push({ kind: "quotation", id: r.id, title: r.client.name, sub: r.number, href: `/quotations/${r.id}` }),
        );
      }),
    );
  if (can(ctx, "catalog.view")) {
    tasks.push(
      db.$queryRaw<{ id: string; code: string | null; nameAr: string }[]>`
        SELECT "id", "code", "nameAr" FROM "Material"
        WHERE "isActive" AND "searchKey" LIKE ${key} ORDER BY "nameAr" LIMIT 5`.then((rows) =>
        rows.forEach((r) =>
          out.push({
            kind: "material",
            id: r.id,
            title: r.nameAr,
            sub: r.code,
            href: `/catalog/materials?q=${encodeURIComponent(r.code ?? r.nameAr)}`,
          }),
        ),
      ),
    );
    tasks.push(
      db.$queryRaw<{ id: string; name: string }[]>`
        SELECT "id", "name" FROM "Supplier"
        WHERE "isActive" AND "searchKey" LIKE ${key} ORDER BY "name" LIMIT 5`.then((rows) =>
        rows.forEach((r) =>
          out.push({
            kind: "supplier",
            id: r.id,
            title: r.name,
            sub: null,
            href: `/catalog/suppliers?q=${encodeURIComponent(r.name)}`,
          }),
        ),
      ),
    );
  }
  if (can(ctx, "employee.view"))
    tasks.push(
      db.$queryRaw<{ id: string; code: string; fullName: string }[]>`
        SELECT "id", "code", "fullName" FROM "Employee"
        WHERE "fullName" ~* ${re} OR "code" ILIKE ${like}
        ORDER BY "isActive" DESC, "fullName" LIMIT 5`.then((rows) =>
        rows.forEach((r) =>
          out.push({ kind: "employee", id: r.id, title: r.fullName, sub: r.code, href: `/hr/employees/${r.id}` }),
        ),
      ),
    );
  await Promise.all(tasks);
  const order = {
    project: 0,
    client: 1,
    estimate: 2,
    quotation: 3,
    employee: 4,
    item: 5,
    material: 6,
    supplier: 7,
  } as const;
  return out.filter((h) => canOpenPath(ctx.role, h.href.split("?")[0]!)).sort((a, b) => order[a.kind] - order[b.kind]);
}

async function projectIdsMatching(re: string, like: string) {
  // a generous cap: the user's scope is applied after this, so a small one could hide their own projects
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Project" WHERE "name" ~* ${re} OR "code" ILIKE ${like} LIMIT 2000`;
  return rows.map((r) => r.id);
}
