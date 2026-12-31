/**
 * Phase 2 seed through the real services (so totals, snapshots, approvals and hashes are exactly what the app makes):
 * a template, an accepted estimate (villa, El Shorouk), a sent v1 + draft v2 (Zagazig), one estimate waiting for
 * review, a template that measures every quantity from the rooms, and a villa of three floors measured from its rooms and
 * its sheets. Idempotent by estimate title. Runs under `tsx --conditions=react-server` (server-only resolves to empty).
 */
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import { decide } from "../src/modules/approvals/service";
import { takeoffInput } from "../src/modules/estimates/schema";
import * as est from "../src/modules/estimates/service";
import { saveTakeoff } from "../src/modules/estimates/takeoff-service";

type Line = [code: string, qty: string];
const TEMPLATE: { section: string; lines: Line[] }[] = [
  {
    section: "مباني",
    lines: [
      ["BW-25", "85"],
      ["BW-12", "120"],
    ],
  },
  {
    section: "محارة",
    lines: [
      ["PL-SP", "560"],
      ["PL-01", "560"],
    ],
  },
  {
    section: "كهرباء",
    lines: [
      ["EL-PT", "28"],
      ["EL-SK", "34"],
      ["EL-DB", "1"],
      ["EL-SW", "28"],
      ["EL-SO", "34"],
    ],
  },
  {
    section: "سباكة",
    lines: [
      ["PB-W", "14"],
      ["PB-D", "10"],
      ["PB-MX", "4"],
      ["PB-VL", "6"],
    ],
  },
  { section: "عزل", lines: [["IN-WP", "32"]] },
  {
    section: "أرضيات",
    lines: [
      ["FL-PRC", "130"],
      ["FL-CER", "20"],
      ["WL-CER", "75"],
    ],
  },
  {
    section: "دهانات",
    lines: [
      ["PT-PL", "420"],
      ["PT-OIL", "24"],
    ],
  },
  {
    section: "جبس بورد",
    lines: [
      ["GB-CL", "60"],
      ["GB-LT", "40"],
    ],
  },
];

/** A three-bedroom apartment as measured on site; the next client's sizes replace these. */
const ROOMS = [
  {
    nameAr: "ريسبشن",
    kind: "RECEPTION",
    length: "6.2",
    width: "4.5",
    doorCount: 1,
    doorWidth: "1",
    windowCount: 1,
    windowWidth: "2.4",
    windowHeight: "1.4",
    lightPoints: 6,
    socketPoints: 8,
    acUnits: 1,
  },
  {
    nameAr: "غرفة نوم رئيسية",
    kind: "BEDROOM",
    length: "4.2",
    width: "3.8",
    doorCount: 1,
    windowCount: 1,
    windowWidth: "1.6",
    windowHeight: "1.3",
    lightPoints: 3,
    socketPoints: 6,
    acUnits: 1,
  },
  {
    nameAr: "غرفة نوم أطفال",
    kind: "BEDROOM",
    count: 2,
    length: "3.6",
    width: "3.2",
    doorCount: 1,
    windowCount: 1,
    windowWidth: "1.4",
    windowHeight: "1.3",
    lightPoints: 2,
    socketPoints: 5,
  },
  { nameAr: "طرقة", kind: "CORRIDOR", length: "5", width: "1.2", doorCount: 5, lightPoints: 3, socketPoints: 1 },
  {
    nameAr: "مطبخ",
    kind: "KITCHEN",
    length: "3.4",
    width: "2.8",
    doorCount: 1,
    windowCount: 1,
    windowWidth: "1",
    windowHeight: "1",
    lightPoints: 2,
    socketPoints: 8,
    waterPoints: 4,
  },
  {
    nameAr: "حمام رئيسي",
    kind: "BATHROOM",
    length: "2.6",
    width: "1.8",
    tileHeight: "2.6",
    doorCount: 1,
    doorWidth: "0.8",
    windowCount: 1,
    windowWidth: "0.6",
    windowHeight: "0.6",
    lightPoints: 2,
    socketPoints: 1,
    waterPoints: 6,
  },
  {
    nameAr: "حمام ضيوف",
    kind: "BATHROOM",
    length: "1.8",
    width: "1.4",
    tileHeight: "2.6",
    doorCount: 1,
    doorWidth: "0.8",
    lightPoints: 1,
    socketPoints: 1,
    waterPoints: 4,
  },
  {
    nameAr: "بلكونة",
    kind: "BALCONY",
    length: "3",
    width: "1.4",
    doorCount: 1,
    doorWidth: "1.6",
    lightPoints: 1,
    socketPoints: 1,
  },
];
/** One of each per apartment, whatever its rooms. */
const FIXED_QTY: Record<string, string> = { "EL-DB": "1" };
const NOT_MEASURED = new Set(["BW-25", "BW-12"]); // new walls come from the plan, not from the room sizes

type Opening = { kind: "DOOR" | "WINDOW" | "OPENING"; count?: number; width: string; height: string };
const door = (width = "0.9", count = 1): Opening => ({ kind: "DOOR", count, width, height: "2.2" });
const window = (width: string, height: string, count = 1): Opening => ({ kind: "WINDOW", count, width, height });
type Points = [lights: number, sockets: number, water?: number];
type Room = [name: string, kind: string, length: string, width: string, openings: Opening[], points: Points];
const VILLA: Record<string, Room[]> = {
  "الدور الأرضي": [
    ["الريسبشن", "RECEPTION", "8.4", "5.2", [door("1.2"), window("2.4", "1.6", 2)], [10, 12]],
    ["السفرة", "RECEPTION", "4.6", "4", [{ kind: "OPENING", width: "2.5", height: "2.6" }], [4, 4]],
    ["المكتب", "OFFICE", "3.8", "3.4", [door(), window("1.6", "1.4")], [2, 6]],
    ["المطبخ", "KITCHEN", "4.2", "3.4", [door(), window("1.2", "1.2")], [4, 10, 4]],
    ["حمام الضيوف", "BATHROOM", "2.2", "1.6", [door("0.8"), window("0.6", "0.6")], [2, 1, 3]],
    ["مدخل السلم", "CORRIDOR", "4.5", "1.6", [door("0.9", 3)], [3, 2]],
  ],
  "الدور الأول": [
    ["غرفة الماستر", "BEDROOM", "5", "4.4", [door(), window("2.2", "1.5")], [4, 8]],
    ["الدريسنج", "OTHER", "2.6", "2.2", [door("0.8")], [2, 1]],
    ["حمام الماستر", "BATHROOM", "3", "2.2", [door("0.8"), window("0.6", "0.6")], [3, 2, 6]],
    ["غرفة نوم ٢", "BEDROOM", "4.2", "3.8", [door(), window("1.6", "1.4")], [2, 6]],
    ["غرفة نوم ٣", "BEDROOM", "4", "3.6", [door(), window("1.6", "1.4")], [2, 6]],
    ["حمام الأولاد", "BATHROOM", "2.4", "1.8", [door("0.8"), window("0.6", "0.6")], [2, 1, 4]],
    ["المعيشة", "RECEPTION", "4.8", "4.2", [window("2.4", "1.6")], [4, 8]],
    ["بلكونة الماستر", "BALCONY", "4", "1.6", [door("1.8")], [2, 1]],
  ],
  الروف: [
    ["غرفة الروف", "BEDROOM", "4", "3.5", [door(), window("1.6", "1.4")], [2, 4]],
    ["حمام الروف", "BATHROOM", "1.8", "1.5", [door("0.8")], [1, 1, 3]],
  ],
};
type Row = [place: string, label: string, length: string, height?: string, deduct?: boolean];
/** What the drawings say and no room does: the new walls, and the lit profiles drawn on the ceilings. */
const VILLA_SHEETS: { key: string; nameAr: string; unitCode: string; code: string; rows: Row[] }[] = [
  {
    key: "brick-25",
    nameAr: "مباني طوبة كاملة",
    unitCode: "m2",
    code: "BW-25",
    rows: [
      ["الدور الأرضي", "واجهة الريسبشن", "8.4", "3.2"],
      ["الدور الأرضي", "خصم شبابيك الريسبشن", "4.8", "1.6", true],
      ["الدور الأول", "حائط الماستر الخارجي", "5", "3"],
      ["الدور الأول", "خصم شباك الماستر", "2.2", "1.5", true],
    ],
  },
  {
    key: "brick-12",
    nameAr: "مباني نص طوبة",
    unitCode: "m2",
    code: "BW-12",
    rows: [
      ["الدور الأرضي", "فاصل المكتب", "3.8", "2.9"],
      ["الدور الأرضي", "خصم باب المكتب", "0.9", "2.2", true],
      ["الدور الأول", "فاصل الدريسنج", "2.6", "2.9"],
      ["الدور الأول", "خصم باب الدريسنج", "0.8", "2.2", true],
      ["الروف", "حمام الروف", "3.3", "2.9"],
    ],
  },
  {
    key: "light",
    nameAr: "بيت نور",
    unitCode: "lm",
    code: "GB-LT",
    rows: [
      ["الريسبشن", "محيط السقف الساقط", "18.6"],
      ["السفرة", "", "9.4"],
      ["المعيشة", "", "11.2"],
    ],
  },
];

async function build(db: PrismaClient, ctx: Ctx, versionId: string, sections: typeof TEMPLATE) {
  const items = new Map(
    (await db.catalogItem.findMany({ select: { id: true, code: true } })).map((i) => [i.code, i.id]),
  );
  for (const s of sections) {
    const { sectionId } = await est.addSection(ctx, { versionId, titleAr: s.section });
    for (const [code, qty] of s.lines) {
      const itemId = items.get(code);
      if (itemId)
        await est.addLine(ctx, { versionId, sectionId, catalogItemId: itemId, qty, clientSuppliedMaterials: false });
    }
  }
}

async function approveAndSend(db: PrismaClient, ctx: Ctx, versionId: string) {
  await est.submitForReview(ctx, versionId);
  const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: versionId, status: "PENDING" } });
  await decide(ctx, { requestId: req.id, decision: "APPROVED" });
  await est.sendVersion(ctx, versionId);
}

export async function seedEstimates(db: PrismaClient) {
  const owner = await db.user.findUniqueOrThrow({ where: { username: "amr" } });
  const manager = await db.user.findUniqueOrThrow({ where: { username: "mahmoud" } });
  const amr: Ctx = { userId: owner.id, role: "OWNER" };
  const mahmoud: Ctx = { userId: manager.id, role: "MANAGER" };
  const shorouk = await db.region.findUniqueOrThrow({ where: { nameAr: "الشروق" } });
  const zagazig = await db.region.findUniqueOrThrow({ where: { nameAr: "الزقازيق" } });
  const karim = await db.client.findUniqueOrThrow({ where: { code: "CL-2026-0001" } });
  const mona = await db.client.findUniqueOrThrow({ where: { code: "CL-2026-0002" } });
  const exists = (title: string) => db.estimate.findFirst({ where: { title }, select: { id: true } });
  let made = 0;

  // 1) template
  const tplTitle = "شقة ١٥٠ م² تشطيب كامل";
  let template = await db.estimate.findFirst({ where: { title: tplTitle, kind: "TEMPLATE" }, select: { id: true } });
  if (!template) {
    const draft = await est.createEstimate(mahmoud, {
      from: { kind: "blank" },
      title: "مسودة القالب",
      regionId: shorouk.id,
    });
    await build(db, mahmoud, draft.versionId, TEMPLATE);
    const t = await est.saveAsTemplate(mahmoud, { versionId: draft.versionId, title: tplTitle });
    template = { id: t.templateId };
    // the scratch draft stays as a normal draft estimate titled "مسودة القالب" — rename it to something useful
    await db.estimate.update({ where: { id: draft.estimateId }, data: { title: "شقة التجمع — مسودة" } });
    made++;
  }

  // 2) accepted estimate for the villa (El Shorouk)
  const villaTitle = "فيلا الشروق — تشطيب كامل";
  if (!(await exists(villaTitle))) {
    const e = await est.createEstimate(mahmoud, {
      from: { kind: "template", templateId: template.id },
      title: villaTitle,
      clientId: karim.id,
      regionId: shorouk.id,
      areaM2: "320",
    });
    const ahmed = await db.contractor.findFirst({ where: { name: "أحمد عبد الحميد" } });
    const brick = await db.estimateLine.findFirst({
      where: { versionId: e.versionId, catalogItem: { code: "BW-25" } },
    });
    if (ahmed && brick) await est.updateLine(mahmoud, { lineId: brick.id, contractorId: ahmed.id });
    await approveAndSend(db, amr, e.versionId);
    await est.recordClientDecision(mahmoud, {
      versionId: e.versionId,
      decision: "ACCEPTED",
      reason: "وافق في اجتماع المكتب",
    });
    made++;
  }

  // 3) Zagazig apartment: v1 sent, v2 draft with a discount
  const zagTitle = "شقة الزقازيق — ١٥٠ م²";
  if (!(await exists(zagTitle))) {
    const e = await est.createEstimate(mahmoud, {
      from: { kind: "template", templateId: template.id },
      title: zagTitle,
      clientId: mona.id,
      regionId: zagazig.id,
      areaM2: "150",
    });
    await approveAndSend(db, mahmoud, e.versionId);
    const v2 = await est.createNextVersion(mahmoud, e.estimateId);
    const rev = (await db.estimateVersion.findUniqueOrThrow({ where: { id: v2.versionId } })).editRevision;
    await est.updateHeader(mahmoud, {
      versionId: v2.versionId,
      expectedRevision: rev,
      discountAmount: "5000",
      discountReason: "تخفيض بعد التفاوض",
    });
    made++;
  }

  // 4) waiting for the manager's review (approvals inbox)
  const reviewTitle = "دوبلكس مدينة نصر — دهانات وأرضيات";
  if (!(await exists(reviewTitle))) {
    const e = await est.createEstimate(mahmoud, {
      from: { kind: "blank" },
      title: reviewTitle,
      regionId: shorouk.id,
      areaM2: "210",
    });
    await build(
      db,
      mahmoud,
      e.versionId,
      TEMPLATE.filter((s) => ["أرضيات", "دهانات"].includes(s.section)),
    );
    await est.submitForReview(mahmoud, e.versionId);
    made++;
  }
  // 5) a template without one typed quantity: a new client's room sizes fill all of it
  const roomsTitle = "شقة ٣ غرف — الكميات من المقاسات";
  if (!(await exists(roomsTitle))) {
    const e = await est.createEstimate(mahmoud, {
      from: { kind: "blank" },
      title: "شقة الشيخ زايد — حصر بالغرف",
      regionId: shorouk.id,
      areaM2: "120",
    });
    const { editRevision } = await db.estimateVersion.findUniqueOrThrow({ where: { id: e.versionId } });
    await saveTakeoff(
      mahmoud,
      takeoffInput.parse({
        versionId: e.versionId,
        expectedRevision: editRevision,
        rooms: ROOMS.map((r) => ({ height: "2.9", ...r })),
      }),
    );
    const items = new Map(
      (await db.catalogItem.findMany({ select: { id: true, code: true } })).map((i) => [i.code, i.id]),
    );
    for (const s of TEMPLATE) {
      const lines = s.lines.map(([code]) => code).filter((code) => !NOT_MEASURED.has(code));
      if (!lines.length) continue;
      const { sectionId } = await est.addSection(mahmoud, { versionId: e.versionId, titleAr: s.section });
      for (const code of lines)
        await est.addLine(mahmoud, {
          versionId: e.versionId,
          sectionId,
          catalogItemId: items.get(code)!,
          qty: FIXED_QTY[code],
          clientSuppliedMaterials: false,
        });
    }
    await est.saveAsTemplate(mahmoud, { versionId: e.versionId, title: roomsTitle, keepRooms: true });
    made++;
  }
  // 6) a villa of three floors: rooms by floor with their own openings, and sheets for what no room says
  const floorsTitle = "فيلا ٣ أدوار — حصر بالأدوار والكشوف";
  if (!(await exists(floorsTitle))) {
    const plan = await db.estimate.findFirstOrThrow({ where: { title: roomsTitle, kind: "TEMPLATE" } });
    const e = await est.createEstimate(mahmoud, {
      from: { kind: "template", templateId: plan.id },
      title: floorsTitle,
      regionId: shorouk.id,
      areaM2: "240",
      unmeasured: true,
    });
    const items = new Map(
      (await db.catalogItem.findMany({ select: { id: true, code: true } })).map((i) => [i.code, i.id]),
    );
    const { sectionId } = await est.addSection(mahmoud, { versionId: e.versionId, titleAr: "مباني" });
    for (const code of ["BW-25", "BW-12"])
      await est.addLine(mahmoud, {
        versionId: e.versionId,
        sectionId,
        catalogItemId: items.get(code)!,
        qty: "1",
        clientSuppliedMaterials: false,
      });
    // the walls come first in the work, so first in the estimate
    const sections = await db.estimateSection.findMany({
      where: { versionId: e.versionId },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    });
    const others = sections.map((s) => s.id).filter((id) => id !== sectionId);
    await est.reorderSections(mahmoud, { versionId: e.versionId, sectionIds: [sectionId, ...others] });
    const lines = await db.estimateLine.findMany({
      where: { versionId: e.versionId, catalogItem: { code: { in: VILLA_SHEETS.map((s) => s.code) } } },
      select: { id: true, catalogItem: { select: { code: true } } },
    });
    const { editRevision } = await db.estimateVersion.findUniqueOrThrow({ where: { id: e.versionId } });
    await saveTakeoff(
      mahmoud,
      takeoffInput.parse({
        versionId: e.versionId,
        expectedRevision: editRevision,
        rooms: Object.entries(VILLA).flatMap(([level, rooms]) =>
          rooms.map(([nameAr, kind, length, width, openings, [lightPoints, socketPoints, waterPoints]]) => ({
            nameAr,
            kind,
            level,
            length,
            width,
            height: "2.9",
            openings,
            lightPoints,
            socketPoints,
            waterPoints,
          })),
        ),
        sheets: VILLA_SHEETS.map(({ rows, code: _code, ...s }) => ({
          ...s,
          rows: rows.map(([place, label, length, width, deduct]) => ({ place, label, length, width, deduct })),
        })),
        rules: lines.map((l) => ({
          lineId: l.id,
          measure: "SHEET",
          sheet: VILLA_SHEETS.find((s) => s.code === l.catalogItem!.code)!.key,
        })),
      }),
    );
    made++;
  }
  return { estimates: made };
}
