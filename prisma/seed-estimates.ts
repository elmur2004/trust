/**
 * Phase 2 seed through the real services (so totals, snapshots, approvals and hashes are exactly what the app makes):
 * a template, an accepted estimate (villa, El Shorouk), a sent v1 + draft v2 (Zagazig), one estimate waiting for
 * review. Idempotent by estimate title. Runs under `tsx --conditions=react-server` (server-only resolves to empty).
 */
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import { decide } from "../src/modules/approvals/service";
import * as est from "../src/modules/estimates/service";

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
  return { estimates: made };
}
