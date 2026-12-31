/**
 * Phase 1 seed: suppliers, contractors, categories, ~40 materials with regional prices, ~35 items with BOM and labour
 * (EGP, 2026 magnitudes). Idempotent: natural keys (codes, names); prices/rates are added only when a series is empty.
 */
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Measure, RoomKind } from "../src/modules/estimates/takeoff";
import { searchKeyOf } from "../src/lib/arabic";

const FROM = new Date("2026-01-01T00:00:00Z");

type Mat = [
  code: string,
  nameAr: string,
  unit: string,
  waste: string,
  price: string,
  shorouk?: string,
  zagazig?: string,
];
const MATERIALS: Mat[] = [
  ["CEM-P", "أسمنت بورتلاندي", "ton", "0", "4200", "4300", "4100"],
  ["CEM-W", "أسمنت أبيض", "ton", "0", "9500"],
  ["SND", "رمل", "m3", "10", "350", "380", "320"],
  ["GRV", "زلط", "m3", "5", "550", "580", "520"],
  ["BRK-R", "طوب أحمر", "pcs", "5", "2.8", "3", "2.6"],
  ["BRK-C", "طوب أسمنتي", "pcs", "3", "6"],
  ["WTR", "مياه", "m3", "0", "25"],
  ["STL", "حديد تسليح", "ton", "3", "38000"],
  ["GYP", "جبس", "kg", "5", "6"],
  ["ADH", "لاصق سيراميك", "kg", "5", "9"],
  ["GRT", "روبة", "kg", "5", "25"],
  ["CER", "سيراميك أرضيات", "m2", "7", "450"],
  ["PRC", "بورسلين", "m2", "8", "750"],
  ["MRB", "رخام", "m2", "10", "1600"],
  ["PTY", "معجون", "kg", "5", "30"],
  ["SLR", "سيلر", "kg", "5", "60"],
  ["PNT-P", "دهان بلاستيك", "kg", "5", "85"],
  ["PNT-O", "دهان زيت", "kg", "5", "120"],
  ["SNDP", "ورق صنفرة", "pcs", "0", "10"],
  ["WIR-2", "سلك كهرباء ٢ مم", "lm", "5", "18"],
  ["WIR-3", "سلك كهرباء ٣ مم", "lm", "5", "26"],
  ["CND", "خرطوم كهرباء", "lm", "5", "7"],
  ["BOX", "علبة كهرباء", "pcs", "0", "6"],
  ["SWT", "مفتاح كهرباء", "pcs", "0", "120"],
  ["SKT", "بريزة", "pcs", "0", "140"],
  ["DB", "لوحة توزيع ١٢ خط", "pcs", "0", "1800"],
  ["PPR-25", "ماسورة PPR ٢٥ مم", "lm", "5", "75"],
  ["PPR-EL", "كوع PPR", "pcs", "0", "12"],
  ["DRN-4", "ماسورة صرف ٤ بوصة", "lm", "5", "110"],
  ["VLV", "محبس", "pcs", "0", "350"],
  ["MXR", "خلاط", "pcs", "0", "2500"],
  ["GB-BRD", "ألواح جبس بورد", "m2", "5", "140"],
  ["GB-PRF", "قطاعات جبس بورد", "lm", "5", "35"],
  ["SCR", "مسامير وبراغي", "pcs", "5", "1"],
  ["MSH", "شبك", "m2", "5", "45"],
  ["ALU", "قطاع ألوميتال", "kg", "3", "220"],
  ["GLS-6", "زجاج ٦ مم", "m2", "5", "650"],
  ["WPM", "لفائف عزل مائي", "m2", "10", "180"],
  ["BIT", "بيتومين", "kg", "5", "40"],
  ["FOAM", "كرانيش فوم", "lm", "5", "45"],
];

type Comp = [materialCode: string, qtyPerUnit: string, wastePct?: string];
type Item = {
  code: string;
  nameAr: string;
  clientLabelAr?: string;
  section: string;
  sub?: string;
  unit: string;
  labor?: string;
  laborShorouk?: string;
  bom?: Comp[];
  fixed?: string;
  supplier?: string;
};
const ITEMS: Item[] = [
  {
    code: "BW-25",
    nameAr: "مباني طوب أحمر ٢٥ سم",
    clientLabelAr: "بناء الحوائط",
    section: "مباني",
    unit: "m2",
    labor: "85",
    laborShorouk: "95",
    bom: [
      ["BRK-R", "55"],
      ["CEM-P", "0.03", "0"],
      ["SND", "0.06"],
      ["WTR", "0.02"],
    ],
  },
  {
    code: "BW-12",
    nameAr: "مباني طوب أحمر ١٢ سم",
    clientLabelAr: "بناء الحوائط",
    section: "مباني",
    unit: "m2",
    labor: "60",
    bom: [
      ["BRK-R", "28"],
      ["CEM-P", "0.015", "0"],
      ["SND", "0.03"],
      ["WTR", "0.01"],
    ],
  },
  {
    code: "BW-C",
    nameAr: "مباني طوب أسمنتي",
    section: "مباني",
    unit: "m2",
    labor: "55",
    bom: [
      ["BRK-C", "12.5"],
      ["CEM-P", "0.012", "0"],
      ["SND", "0.025"],
      ["WTR", "0.01"],
    ],
  },
  {
    code: "PL-SP",
    nameAr: "طرطشة عمومية",
    section: "محارة",
    unit: "m2",
    labor: "15",
    bom: [
      ["CEM-P", "0.004"],
      ["SND", "0.008"],
    ],
  },
  {
    code: "PL-01",
    nameAr: "بياض محارة داخلي",
    clientLabelAr: "المحارة",
    section: "محارة",
    unit: "m2",
    labor: "75",
    laborShorouk: "85",
    bom: [
      ["CEM-P", "0.012", "0"],
      ["SND", "0.035"],
      ["WTR", "0.01"],
    ],
  },
  {
    code: "PL-EXT",
    nameAr: "بياض محارة خارجي",
    section: "محارة",
    unit: "m2",
    labor: "95",
    bom: [
      ["CEM-P", "0.014", "0"],
      ["SND", "0.04"],
      ["MSH", "0.2"],
      ["WTR", "0.012"],
    ],
  },
  {
    code: "EL-PT",
    nameAr: "تأسيس نقطة إنارة",
    clientLabelAr: "تأسيس الكهرباء",
    section: "كهرباء",
    sub: "تأسيس كهرباء",
    unit: "pcs",
    labor: "150",
    bom: [
      ["WIR-2", "12"],
      ["CND", "8"],
      ["BOX", "1"],
    ],
  },
  {
    code: "EL-SK",
    nameAr: "تأسيس نقطة بريزة",
    clientLabelAr: "تأسيس الكهرباء",
    section: "كهرباء",
    sub: "تأسيس كهرباء",
    unit: "pcs",
    labor: "170",
    bom: [
      ["WIR-3", "12"],
      ["CND", "8"],
      ["BOX", "1"],
    ],
  },
  {
    code: "EL-DB",
    nameAr: "تركيب لوحة توزيع",
    section: "كهرباء",
    sub: "تشطيب كهرباء",
    unit: "pcs",
    labor: "600",
    bom: [["DB", "1"]],
  },
  {
    code: "EL-SW",
    nameAr: "تركيب مفتاح",
    section: "كهرباء",
    sub: "تشطيب كهرباء",
    unit: "pcs",
    labor: "40",
    bom: [["SWT", "1"]],
  },
  {
    code: "EL-SO",
    nameAr: "تركيب بريزة",
    section: "كهرباء",
    sub: "تشطيب كهرباء",
    unit: "pcs",
    labor: "40",
    bom: [["SKT", "1"]],
  },
  {
    code: "PB-W",
    nameAr: "تأسيس نقطة مياه",
    clientLabelAr: "تأسيس السباكة",
    section: "سباكة",
    sub: "تأسيس سباكة",
    unit: "pcs",
    labor: "250",
    bom: [
      ["PPR-25", "6"],
      ["PPR-EL", "4"],
    ],
  },
  {
    code: "PB-D",
    nameAr: "تأسيس نقطة صرف",
    clientLabelAr: "تأسيس السباكة",
    section: "سباكة",
    sub: "تأسيس سباكة",
    unit: "pcs",
    labor: "200",
    bom: [["DRN-4", "3"]],
  },
  {
    code: "PB-MX",
    nameAr: "تركيب خلاط",
    section: "سباكة",
    sub: "أجهزة صحية",
    unit: "pcs",
    labor: "300",
    bom: [["MXR", "1"]],
  },
  {
    code: "PB-VL",
    nameAr: "تركيب محبس",
    section: "سباكة",
    sub: "أجهزة صحية",
    unit: "pcs",
    labor: "120",
    bom: [["VLV", "1"]],
  },
  {
    code: "IN-WP",
    nameAr: "عزل حمامات بالرولات",
    clientLabelAr: "عزل الحمامات",
    section: "عزل",
    unit: "m2",
    labor: "60",
    bom: [
      ["WPM", "1.1"],
      ["BIT", "0.3"],
    ],
  },
  {
    code: "FL-CER",
    nameAr: "تركيب سيراميك أرضيات",
    clientLabelAr: "تركيب الأرضيات",
    section: "أرضيات",
    unit: "m2",
    labor: "120",
    bom: [
      ["CER", "1"],
      ["ADH", "5"],
      ["GRT", "0.5"],
    ],
  },
  {
    code: "FL-SKR",
    nameAr: "وزرة سيراميك",
    section: "أرضيات",
    unit: "lm",
    labor: "35",
    bom: [
      ["CER", "0.1"],
      ["ADH", "0.5"],
    ],
  },
  {
    code: "FL-PRC",
    nameAr: "تركيب بورسلين أرضيات",
    clientLabelAr: "تركيب الأرضيات",
    section: "أرضيات",
    unit: "m2",
    labor: "160",
    bom: [
      ["PRC", "1"],
      ["ADH", "6"],
      ["GRT", "0.5"],
    ],
  },
  {
    code: "FL-MRB",
    nameAr: "تركيب رخام سلالم",
    section: "أرضيات",
    unit: "lm",
    labor: "250",
    bom: [
      ["MRB", "0.35"],
      ["CEM-P", "0.006", "0"],
      ["SND", "0.015"],
    ],
  },
  {
    code: "WL-CER",
    nameAr: "تركيب سيراميك حوائط",
    clientLabelAr: "تركيب سيراميك الحمامات والمطبخ",
    section: "أرضيات",
    unit: "m2",
    labor: "130",
    bom: [
      ["CER", "1"],
      ["ADH", "5.5"],
      ["GRT", "0.5"],
    ],
  },
  {
    code: "PT-PL",
    nameAr: "دهانات بلاستيك ٣ أوجه",
    clientLabelAr: "الدهانات",
    section: "دهانات",
    unit: "m2",
    labor: "55",
    bom: [
      ["PTY", "0.6"],
      ["SLR", "0.12"],
      ["PNT-P", "0.35"],
      ["SNDP", "0.05", "0"],
    ],
  },
  {
    code: "PT-OIL",
    nameAr: "دهانات زيت للأبواب",
    section: "دهانات",
    unit: "m2",
    labor: "70",
    bom: [
      ["PTY", "0.4"],
      ["PNT-O", "0.3"],
      ["SNDP", "0.08", "0"],
    ],
  },
  {
    code: "GB-CL",
    nameAr: "أسقف جبس بورد",
    clientLabelAr: "الأسقف",
    section: "جبس بورد",
    unit: "m2",
    labor: "140",
    bom: [
      ["GB-BRD", "1.05", "0"],
      ["GB-PRF", "3"],
      ["SCR", "15"],
    ],
  },
  {
    code: "GB-LT",
    nameAr: "بيت نور جبس بورد",
    section: "جبس بورد",
    unit: "lm",
    labor: "110",
    bom: [
      ["GB-BRD", "0.6", "0"],
      ["GB-PRF", "4"],
      ["SCR", "10"],
    ],
  },
  {
    code: "GB-FM",
    nameAr: "تركيب كرانيش فوم",
    section: "جبس بورد",
    unit: "lm",
    bom: [
      ["FOAM", "1"],
      ["GYP", "0.2"],
    ],
  }, // no labour on purpose (demo "missing price")
  {
    code: "AL-WN",
    nameAr: "شبابيك ألوميتال",
    clientLabelAr: "الشبابيك",
    section: "ألوميتال",
    unit: "m2",
    labor: "400",
    bom: [
      ["ALU", "6"],
      ["GLS-6", "1"],
    ],
  },
  {
    code: "CO-WP",
    nameAr: "توريد وتركيب ورق حائط",
    section: "أعمال شركات",
    unit: "m2",
    fixed: "450",
    supplier: "شركة الأمل لورق الحائط",
  },
  {
    code: "CO-SH",
    nameAr: "توريد وتركيب شيش حصيرة",
    section: "أعمال شركات",
    unit: "m2",
    fixed: "1800",
    supplier: "مصنع النور للألوميتال",
  },
  {
    code: "CO-DR",
    nameAr: "باب خشب حشو",
    section: "نجارة",
    unit: "pcs",
    fixed: "6500",
    supplier: "ورشة الحاج سيد للنجارة",
  },
  {
    code: "CO-KT",
    nameAr: "مطبخ ألوميتال",
    section: "أعمال شركات",
    unit: "lm",
    fixed: "5200",
    supplier: "مصنع النور للألوميتال",
  },
];

const DRY: RoomKind[] = ["RECEPTION", "BEDROOM", "CORRIDOR", "OFFICE"];

const SUPPLIERS: [name: string, category: string, phone: string][] = [
  ["شركة الأمل لورق الحائط", "ورق حائط", "01011112222"],
  ["مصنع النور للألوميتال", "ألوميتال وشيش", "01122223333"],
  ["الجوهرة للسيراميك", "سيراميك وبورسلين", "01233334444"],
  ["ورشة الحاج سيد للنجارة", "نجارة", "01544445555"],
  ["مخازن العربي للأدوات الصحية", "أدوات صحية", "01055556666"],
];

const CONTRACTORS: [name: string, trades: string[], phone: string, rating: number, regions: string[]][] = [
  ["أحمد عبد الحميد", ["مباني", "محارة"], "01066667777", 5, ["الشروق", "القاهرة الجديدة"]],
  ["محمود السباك", ["سباكة"], "01177778888", 4, ["الزقازيق"]],
  ["كريم الكهربائي", ["كهرباء"], "01288889999", 4, ["الشروق", "الزقازيق", "القاهرة الجديدة"]],
  ["حسن النقاش", ["دهانات"], "01599990000", 3, ["الشروق"]],
];

export async function seedCatalog(db: PrismaClient) {
  const units = new Map((await db.unit.findMany()).map((u) => [u.code, u.id]));
  const regions = new Map((await db.region.findMany()).map((r) => [r.nameAr, r.id]));
  const shorouk = regions.get("الشروق")!;
  const zagazig = regions.get("الزقازيق")!;

  const suppliers = new Map<string, string>();
  for (const [name, category, phone] of SUPPLIERS) {
    const s =
      (await db.supplier.findFirst({ where: { name } })) ??
      (await db.supplier.create({ data: { name, category, phone, searchKey: searchKeyOf(name, category, phone) } }));
    suppliers.set(name, s.id);
  }

  const contractors = new Map<string, string>();
  for (const [name, trades, phone, rating, rs] of CONTRACTORS) {
    let c = await db.contractor.findFirst({ where: { name } });
    if (!c) {
      c = await db.contractor.create({
        data: { name, trades, phone, rating, searchKey: searchKeyOf(name, ...trades, phone) },
      });
      await db.contractorRegion.createMany({
        data: rs.map((r) => ({ contractorId: c!.id, regionId: regions.get(r)! })),
      });
    }
    contractors.set(name, c.id);
  }

  const materials = new Map<string, string>();
  for (const [code, nameAr, unit, waste, price, sh, zg] of MATERIALS) {
    const m = await db.material.upsert({
      where: { code },
      update: {},
      create: {
        code,
        nameAr,
        baseUnitId: units.get(unit)!,
        defaultWastePct: waste,
        searchKey: searchKeyOf(code, nameAr),
      },
    });
    materials.set(code, m.id);
    if ((await db.materialPrice.count({ where: { materialId: m.id } })) === 0) {
      await db.materialPrice.createMany({
        data: [
          { materialId: m.id, unitPrice: price, effectiveFrom: FROM, source: "seed" },
          ...(sh ? [{ materialId: m.id, regionId: shorouk, unitPrice: sh, effectiveFrom: FROM, source: "seed" }] : []),
          ...(zg ? [{ materialId: m.id, regionId: zagazig, unitPrice: zg, effectiveFrom: FROM, source: "seed" }] : []),
        ],
      });
    }
  }
  // a price rise during the year → sparkline history and a "newer price" for drafts
  const cement = materials.get("CEM-P")!;
  if ((await db.materialPrice.count({ where: { materialId: cement, regionId: null } })) === 1)
    await db.materialPrice.createMany({
      data: [
        { materialId: cement, unitPrice: "4350", effectiveFrom: new Date("2026-06-01T00:00:00Z"), source: "seed" },
        { materialId: cement, unitPrice: "4500", effectiveFrom: new Date("2026-10-01T00:00:00Z"), source: "seed" },
      ],
    });
  // a bag of cement = 50 kg-style conversion: 1 ton cement bought in 20 bags
  const bag = units.get("bag");
  if (bag && !(await db.materialUnitConversion.findFirst({ where: { materialId: cement, fromUnitId: bag } })))
    await db.materialUnitConversion.create({
      data: { materialId: cement, fromUnitId: bag, toUnitId: units.get("ton")!, factor: "0.05" },
    });

  const sections = new Map<string, string>();
  const order = [
    "مباني",
    "محارة",
    "كهرباء",
    "سباكة",
    "عزل",
    "أرضيات",
    "دهانات",
    "جبس بورد",
    "نجارة",
    "ألوميتال",
    "أعمال شركات",
  ];
  for (const [i, nameAr] of order.entries()) {
    const c =
      (await db.itemCategory.findFirst({ where: { nameAr, parentId: null } })) ??
      (await db.itemCategory.create({ data: { nameAr, sortOrder: i * 10 } }));
    sections.set(nameAr, c.id);
  }
  const subs = new Map<string, string>();
  for (const it of ITEMS.filter((x) => x.sub)) {
    const parentId = sections.get(it.section)!;
    const k = `${parentId}|${it.sub}`;
    if (subs.has(k)) continue;
    const c =
      (await db.itemCategory.findFirst({ where: { nameAr: it.sub!, parentId } })) ??
      (await db.itemCategory.create({ data: { nameAr: it.sub!, parentId } }));
    subs.set(k, c.id);
  }

  const items = new Map<string, string>();
  for (const it of ITEMS) {
    const supplierId = it.supplier ? suppliers.get(it.supplier)! : null;
    const categoryId = it.sub ? subs.get(`${sections.get(it.section)}|${it.sub}`)! : sections.get(it.section)!;
    const existing = await db.catalogItem.findUnique({ where: { code: it.code } });
    const item =
      existing ??
      (await db.catalogItem.create({
        data: {
          code: it.code,
          nameAr: it.nameAr,
          clientLabelAr: it.clientLabelAr ?? null,
          categoryId,
          unitId: units.get(it.unit)!,
          supplierId,
          pricingMode: it.fixed ? "FIXED" : "BOM_PLUS_LABOR",
          fixedUnitPrice: it.fixed ?? null,
          searchKey: searchKeyOf(it.code, it.nameAr),
          components: it.bom
            ? {
                create: it.bom.map(([mc, q, w], i) => ({
                  materialId: materials.get(mc)!,
                  qtyPerUnit: q,
                  wastePct: w ?? null,
                  sortOrder: i,
                })),
              }
            : undefined,
        },
      }));
    items.set(it.code, item.id);
    if (it.labor && (await db.laborRate.count({ where: { itemId: item.id } })) === 0) {
      await db.laborRate.createMany({
        data: [
          { itemId: item.id, unitRate: it.labor, effectiveFrom: FROM },
          ...(it.laborShorouk
            ? [{ itemId: item.id, regionId: shorouk, unitRate: it.laborShorouk, effectiveFrom: FROM }]
            : []),
        ],
      });
    }
  }

  // contractor overrides ("هعتبر أحمد خامة"): Ahmed's brick walls in El Shorouk, Hassan's paint
  const overrides: [contractor: string, item: string, region: string | null, rate: string][] = [
    ["أحمد عبد الحميد", "BW-25", shorouk, "80"],
    ["أحمد عبد الحميد", "PL-01", shorouk, "78"],
    ["حسن النقاش", "PT-PL", null, "50"],
  ];
  for (const [c, i, r, rate] of overrides) {
    const contractorId = contractors.get(c)!;
    const itemId = items.get(i)!;
    if (!(await db.laborRate.findFirst({ where: { itemId, contractorId } })))
      await db.laborRate.create({ data: { itemId, contractorId, regionId: r, unitRate: rate, effectiveFrom: FROM } });
  }

  // "بند بياخد معاه": tiling suggests skirting (0.4 m.l. per m²)
  const bundles: [parent: string, child: string, ratio: string][] = [
    ["FL-CER", "FL-SKR", "0.4"],
    ["FL-PRC", "FL-SKR", "0.4"],
  ];
  for (const [p, c, ratio] of bundles) {
    await db.itemBundle.upsert({
      where: { parentItemId_childItemId: { parentItemId: items.get(p)!, childItemId: items.get(c)! } },
      update: {},
      create: { parentItemId: items.get(p)!, childItemId: items.get(c)!, qtyRatio: ratio },
    });
  }

  // what an estimate's take-off measures each item from: an estimate with rooms needs no typed quantities
  const usual: [code: string, measure: Measure, rooms?: RoomKind[], factor?: string][] = [
    ["PL-SP", "WALLS_AND_CEILING"],
    ["PL-01", "WALLS_AND_CEILING"],
    ["EL-PT", "LIGHT_POINTS"],
    ["EL-SW", "LIGHT_POINTS"],
    ["EL-SK", "SOCKET_POINTS"],
    ["EL-SO", "SOCKET_POINTS"],
    ["PB-W", "WATER_POINTS"],
    ["PB-D", "ROOM_COUNT", ["BATHROOM", "KITCHEN"], "3"],
    ["PB-MX", "ROOM_COUNT", ["BATHROOM", "KITCHEN"], "2"],
    ["PB-VL", "ROOM_COUNT", ["BATHROOM", "KITCHEN"], "2"],
    ["IN-WP", "WATERPROOFING", ["BATHROOM"]],
    ["FL-PRC", "FLOOR_AREA", DRY],
    ["FL-CER", "FLOOR_AREA", ["BATHROOM", "KITCHEN", "BALCONY"]],
    ["FL-SKR", "SKIRTING", DRY],
    ["WL-CER", "WALL_TILES", ["BATHROOM", "KITCHEN"]],
    ["PT-PL", "WALLS_AND_CEILING", DRY],
    ["PT-OIL", "DOOR_COUNT", [], "4"],
    ["GB-CL", "CEILING_AREA", ["BATHROOM", "KITCHEN", "CORRIDOR"]],
    ["GB-LT", "PERIMETER", ["RECEPTION"]],
    ["AL-WN", "WINDOW_AREA"],
    ["CO-DR", "DOOR_COUNT"],
  ];
  for (const [code, takeoffMeasure, takeoffRooms = [], takeoffFactor = "1"] of usual)
    await db.catalogItem.updateMany({
      where: { code, takeoffMeasure: null },
      data: { takeoffMeasure, takeoffRooms, takeoffFactor },
    });

  return { materials: materials.size, items: items.size, suppliers: suppliers.size, contractors: contractors.size };
}
