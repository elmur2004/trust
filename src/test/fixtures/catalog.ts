/** Catalog builders for integration tests: units, a region, materials with prices, BOM items with labour. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";

export async function ensureUnits(db: PrismaClient) {
  const defs = [
    ["m2", "م²", "m²"],
    ["m3", "م³", "m³"],
    ["pcs", "عدد", "pcs"],
    ["ton", "طن", "ton"],
    ["kg", "كجم", "kg"],
    ["bag", "شكارة", "bag"],
    ["lm", "م.ط", "lm"],
    ["lumpsum", "مقطوعية", "lump sum"],
  ] as const;
  const out: Record<string, string> = {};
  for (const [code, nameAr, nameEn] of defs) {
    const u = await db.unit.upsert({ where: { code }, update: {}, create: { code, nameAr, nameEn } });
    out[code] = u.id;
  }
  return out;
}

/** "مباني طوب أحمر" with 4 materials (global prices), a global labour rate of 85 and a region. */
export async function buildBrickCatalog(db: PrismaClient) {
  const tag = randomUUID().slice(0, 6);
  const units = await ensureUnits(db);
  const region = await db.region.create({ data: { nameAr: `منطقة ${tag}` } });
  const category = await db.itemCategory.create({ data: { nameAr: `مباني ${tag}` } });
  const mk = (nameAr: string, unit: string, waste: string) =>
    db.material.create({
      data: {
        nameAr: `${nameAr} ${tag}`,
        baseUnitId: units[unit]!,
        defaultWastePct: waste,
        searchKey: `${nameAr} ${tag}`,
      },
    });
  const brick = await mk("طوب أحمر", "pcs", "5");
  const cement = await mk("أسمنت", "ton", "2");
  const sand = await mk("رمل", "m3", "10");
  const water = await mk("مياه", "m3", "0");
  const day = new Date("2026-01-01T00:00:00Z");
  for (const [m, price] of [
    [brick, "2.5"],
    [cement, "4000"],
    [sand, "350"],
    [water, "20"],
  ] as const)
    await db.materialPrice.create({ data: { materialId: m.id, unitPrice: price, effectiveFrom: day } });

  const item = await db.catalogItem.create({
    data: {
      nameAr: `مباني طوب أحمر ٢٥سم ${tag}`,
      categoryId: category.id,
      unitId: units.m2!,
      searchKey: `مباني طوب احمر ${tag}`,
      components: {
        create: [
          { materialId: brick.id, qtyPerUnit: "55", sortOrder: 0 },
          { materialId: cement.id, qtyPerUnit: "0.03", wastePct: "0", sortOrder: 1 },
          { materialId: sand.id, qtyPerUnit: "0.06", sortOrder: 2 },
          { materialId: water.id, qtyPerUnit: "0.02", sortOrder: 3 },
        ],
      },
    },
  });
  await db.laborRate.create({ data: { itemId: item.id, unitRate: "85", effectiveFrom: day } });
  return { units, region, category, materials: { brick, cement, sand, water }, item, tag };
}
