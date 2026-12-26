/**
 * Excel export in the import's own column layout (first header = the Arabic alias autoMap knows), so a downloaded file
 * can be edited and imported back. The date column is left empty on purpose: a price changed in the file starts today,
 * an unchanged one adds nothing. Costs: catalog.view only, the roles that see them on the pages.
 */
import "server-only";
import ExcelJS from "exceljs";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { asDbDate, todayCairo } from "@/lib/time";
import { pickLaborRate, pickMaterialPrice } from "./pricing";

export const EXPORT_KINDS = ["materials", "items"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

const HEADERS: Record<ExportKind, string[]> = {
  materials: ["الكود", "اسم الخامة", "الاسم إنجليزي", "الوحدة", "الهالك", "السعر", "المنطقة", "المورد", "التاريخ"],
  items: [
    "الكود",
    "اسم البند",
    "english",
    "القسم",
    "الوحدة",
    "طريقة التسعير",
    "السعر المقطوع",
    "المصنعية",
    "المنطقة",
    "المورد",
  ],
};

/** A numeric cell for Excel. 14 significant digits at most, which the import reads back exactly. */
const cell = (decimal: string | null | undefined) => (decimal == null ? null : Number(decimal));

/** Today's value of every series found in `rows`, as `pick` sees it. */
const bySeries = <T>(rows: T[], keyOf: (r: T) => string) => {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(keyOf(r), [...(out.get(keyOf(r)) ?? []), r]);
  return [...out.values()];
};

const window = (at: Date) => ({
  effectiveFrom: { lte: at },
  OR: [{ effectiveTo: null }, { effectiveTo: { gte: at } }],
});
const iso = <T extends { effectiveFrom: Date; effectiveTo: Date | null }>(r: T) => ({
  ...r,
  effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10),
  effectiveTo: r.effectiveTo?.toISOString().slice(0, 10) ?? null,
});

async function materialRows(today: string) {
  const [materials, regions] = await Promise.all([
    db.material.findMany({
      where: { isActive: true },
      orderBy: { nameAr: "asc" },
      select: {
        code: true,
        nameAr: true,
        nameEn: true,
        defaultWastePct: true,
        baseUnit: { select: { nameAr: true } },
        prices: { where: window(asDbDate(today)), include: { supplier: { select: { name: true } } } },
      },
    }),
    db.region.findMany({ where: { isActive: true }, select: { id: true, nameAr: true } }),
  ]);
  const regionName = new Map(regions.map((r) => [r.id, r.nameAr]));
  return materials.flatMap((m) => {
    const head = [m.code, m.nameAr, m.nameEn, m.baseUnit.nameAr, cell(m.defaultWastePct.toString())];
    const prices = m.prices.filter((p) => !p.regionId || regionName.has(p.regionId)).map(iso);
    const rows = bySeries(prices, (p) => `${p.regionId ?? ""}|${p.supplierId ?? ""}`).map((series) => {
      const { regionId, supplierId } = series[0]!;
      // one series only, so whichever tier matches is its newest price
      const hit = pickMaterialPrice(series, { regionId, supplierId, at: today })!.row;
      return [
        ...head,
        cell(hit.unitPrice.toString()),
        regionId ? regionName.get(regionId)! : null,
        series[0]!.supplier?.name ?? null,
        null,
      ];
    });
    return rows.length ? rows : [[...head, null, null, null, null]];
  });
}

async function itemRows(today: string) {
  const [items, regions] = await Promise.all([
    db.catalogItem.findMany({
      where: { isActive: true },
      orderBy: { nameAr: "asc" },
      select: {
        code: true,
        nameAr: true,
        nameEn: true,
        pricingMode: true,
        fixedUnitPrice: true,
        category: { select: { nameAr: true } },
        unit: { select: { nameAr: true } },
        supplier: { select: { name: true } },
        laborRates: { where: { contractorId: null, ...window(asDbDate(today)) } },
      },
    }),
    db.region.findMany({ where: { isActive: true }, select: { id: true, nameAr: true } }),
  ]);
  const regionName = new Map(regions.map((r) => [r.id, r.nameAr]));
  return items.flatMap((i) => {
    const fixed = i.pricingMode === "FIXED";
    const row = (rate: string | null, regionId: string | null) => [
      i.code,
      i.nameAr,
      i.nameEn,
      i.category.nameAr,
      i.unit.nameAr,
      fixed ? "مقطوع" : "خامات + مصنعية",
      cell(i.fixedUnitPrice?.toString()),
      cell(rate),
      regionId ? regionName.get(regionId)! : null,
      i.supplier?.name ?? null,
    ];
    if (fixed) return [row(null, null)];
    const rates = i.laborRates.filter((r) => !r.regionId || regionName.has(r.regionId)).map(iso);
    const rows = bySeries(rates, (r) => r.regionId ?? "").map((series) => {
      const { regionId } = series[0]!;
      const hit = pickLaborRate(series, { regionId, contractorId: null, at: today })!.row;
      return row(hit.unitRate.toString(), regionId);
    });
    return rows.length ? rows : [row(null, null)];
  });
}

export async function exportCatalog(ctx: Ctx, kind: ExportKind): Promise<ArrayBuffer> {
  assertCan(ctx, "catalog.view");
  const today = todayCairo();
  const rows = kind === "materials" ? await materialRows(today) : await itemRows(today);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind === "materials" ? "الخامات" : "البنود", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
  });
  ws.addRow(HEADERS[kind]).font = { bold: true };
  ws.addRows(rows);
  ws.columns.forEach((c, i) => (c.width = i === 1 ? 40 : 16));
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
