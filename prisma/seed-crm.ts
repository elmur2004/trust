/**
 * Phase 3 seed through the real services: the services price list (owner to confirm the prices), leads in every
 * pipeline stage with visits, quotations in each status, a draft and an issued invoice. Idempotent by client name.
 */
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import { workDateOf } from "../src/lib/time";
import * as crm from "../src/modules/crm/service";
import * as fin from "../src/modules/finance/service";
import * as q from "../src/modules/quotations/service";

const SERVICES = [
  { code: "SITE_VISIT", nameAr: "زيارة موقع ومعاينة", basis: "PER_VISIT", defaultPrice: "500", sortOrder: 0 },
  { code: "ESTIMATE_PREP", nameAr: "عمل مقايسة تفصيلية", basis: "FIXED", defaultPrice: "1500", sortOrder: 1 },
  { code: "CONSULTATION", nameAr: "استشارة هندسية", basis: "FIXED", defaultPrice: "1000", sortOrder: 2 },
  { code: "DESIGN_2D", nameAr: "تصميم 2D", basis: "PER_M2", defaultPrice: "100", sortOrder: 3 },
  { code: "DESIGN_3D", nameAr: "تصميم 3D", basis: "PER_M2", defaultPrice: "250", sortOrder: 4 },
] as const;

export async function seedCrm(db: PrismaClient) {
  const manager = await db.user.findUniqueOrThrow({ where: { username: "mahmoud" } });
  const accountant = await db.user.findUniqueOrThrow({ where: { username: "ahmed.acc" } });
  const engineer = await db.user.findUniqueOrThrow({ where: { username: "shaimaa" } });
  const M: Ctx = { userId: manager.id, role: "MANAGER" };
  const A: Ctx = { userId: accountant.id, role: "ACCOUNTANT" };

  const svc = new Map<string, string>();
  for (const s of SERVICES) {
    const existing = await db.service.findUnique({ where: { code: s.code } });
    svc.set(s.code, existing?.id ?? (await q.saveService(M, { ...s, isFree: false })).id);
  }

  // client codes continue after the Phase 0 seed (CL-<year>-0001/0002 were created directly)
  const year = workDateOf(new Date()).slice(0, 4);
  const maxCode = await db.client.findFirst({
    where: { code: { startsWith: `CL-${year}-` } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const next = maxCode ? Number(maxCode.code.slice(-4)) + 1 : 1;
  await db.sequence.upsert({
    where: { key: `CLIENT-${year}` },
    update: {},
    create: { key: `CLIENT-${year}`, prefix: `CL-${year}-`, nextValue: next, padding: 4 },
  });

  const shorouk = await db.region.findUnique({ where: { nameAr: "الشروق" } });
  const newCairo = await db.region.findUnique({ where: { nameAr: "القاهرة الجديدة" } });
  let made = 0;
  const lead = async (
    name: string,
    phone: string,
    source: "facebook" | "instagram" | "referral" | "whatsapp",
    regionId?: string,
  ) => {
    const found = await db.client.findFirst({ where: { name }, select: { id: true } });
    if (found) return null;
    made++;
    return (await crm.createClient(M, { name, phone, source, regionId: regionId ?? null, ownerUserId: manager.id }))
      .clientId;
  };

  // LEAD with an overdue follow-up
  const l1 = await lead("أ. هاني رمضان", "01055501001", "facebook", newCairo?.id);
  if (l1)
    await crm.setNextAction(M, {
      clientId: l1,
      nextAction: "اتصل يحدد ميعاد زيارة",
      nextActionAt: new Date(Date.now() - 86400_000).toISOString(),
    });
  await lead("م. سارة عادل", "01155501002", "instagram", shorouk?.id);

  // VISIT: paid visit scheduled tomorrow
  const v1 = await lead("أ. وليد شكري", "01255501003", "referral", shorouk?.id);
  if (v1)
    await crm.scheduleVisit(M, {
      clientId: v1,
      scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
      engineerId: engineer.id,
      isPaid: true,
      place: "30.1397, 31.6226",
      notes: "الدور التالت، كلّم البواب يفتح الشقة",
    });

  // QUOTATION: visit done → quotation sent
  const q1 = await lead("د. ياسمين فاروق", "01555501004", "whatsapp", newCairo?.id);
  if (q1) {
    const { visitId } = await crm.scheduleVisit(M, {
      clientId: q1,
      scheduledAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
      engineerId: engineer.id,
      isPaid: true,
    });
    await crm.completeVisit(M, { visitId, outcome: "شقة 180 م² محتاجة تشطيب كامل وتصميم ريسبشن" });
    const quo = await q.createQuotation(M, {
      clientId: q1,
      fromVisitId: visitId,
      serviceIds: [svc.get("ESTIMATE_PREP")!],
    });
    await q.sendQuotation(M, quo.quotationId);
  }

  // accepted quotation → draft invoice; another one issued
  const q2 = await lead("أ. مصطفى الجندي", "01055501005", "referral", shorouk?.id);
  if (q2) {
    const quo = await q.createQuotation(M, {
      clientId: q2,
      serviceIds: [svc.get("ESTIMATE_PREP")!, svc.get("CONSULTATION")!],
    });
    await q.sendQuotation(M, quo.quotationId);
    await q.recordQuotationDecision(M, { quotationId: quo.quotationId, decision: "ACCEPTED" });
  }
  const q3 = await lead("م. إيمان صبري", "01155501006", "facebook", shorouk?.id);
  if (q3) {
    const quo = await q.createQuotation(M, { clientId: q3, serviceIds: [svc.get("DESIGN_3D")!] });
    const line = await db.quotationLine.findFirstOrThrow({ where: { quotationId: quo.quotationId } });
    await q.updateQuotationLine(M, { lineId: line.id, qty: "120" });
    await q.sendQuotation(M, quo.quotationId);
    const r = await q.recordQuotationDecision(M, { quotationId: quo.quotationId, decision: "ACCEPTED" });
    if (r.invoiceId) await fin.issueInvoice(A, { invoiceId: r.invoiceId });
  }

  // LOST
  const lost = await lead("أ. طارق منصور", "01255501007", "facebook", newCairo?.id);
  if (lost) await crm.moveStage(M, { clientId: lost, to: "LOST", lostReasonCode: "PRICE", note: "شاف السعر عالي" });

  return { clients: made };
}
