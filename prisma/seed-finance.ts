/**
 * Phase 7 seed through the real services:
 * - custody: an advance to م. شيماء, two approved spends (one with a receipt photo, one without a receipt), a
 *   settlement, then two spends waiting for review; an advance and an approved spend for م. يوسف on the flat;
 * - finance: the villa's first milestone invoiced and paid in full, the second invoiced, overdue and partly paid
 *   (an OPEN overdue suggestion); a manual invoice on the Zagazig flat, overdue, with the portal locked from its
 *   suggestion (the flat's negative-position suggestion stays OPEN); the transfer and InstaPay payments carry receipts;
 * - chat: a few internal and client messages on both projects (cards come from the services).
 * Idempotent: skipped when any client payment exists.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import { addDays, todayCairo } from "../src/lib/time";
import { ensureConversations, sendMessage } from "../src/modules/chat/service";
import * as custody from "../src/modules/custody/service";
import { evaluateProject, lockPortal } from "../src/modules/finance/lock";
import { createManualInvoice, createMilestoneInvoice, recordPayment } from "../src/modules/finance/payments";
import { issueInvoice } from "../src/modules/finance/service";
import { uploadFile, uploadImage } from "../src/modules/media/service";

const receipt = (k: number) =>
  sharp({ create: { width: 480, height: 640, channels: 3, background: { r: 246, g: 242, b: 232 } } })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640">${Array.from(
            { length: 12 },
            (_, i) =>
              `<rect x="40" y="${80 + i * 40}" width="${200 + ((i * 37 + k * 13) % 200)}" height="10" fill="#9a9384"/>`,
          ).join("")}</svg>`,
        ),
      },
    ])
    .jpeg()
    .toBuffer();

export async function seedFinance(db: PrismaClient) {
  if ((await db.clientPayment.count()) > 0) return { seeded: false };
  const villa = await db.project.findUnique({ where: { code: "PRJ-2026-0001" }, select: { id: true, clientId: true } });
  const flat = await db.project.findUnique({ where: { code: "PRJ-2026-0002" }, select: { id: true, clientId: true } });
  if (!villa || !flat) return { seeded: false };
  const user = (username: string) =>
    db.user.findUniqueOrThrow({ where: { username }, select: { id: true, employee: { select: { id: true } } } });
  const [amr, mahmoud, ahmed, shaimaa, youssef, karim] = await Promise.all(
    ["amr", "mahmoud", "ahmed.acc", "shaimaa", "youssef", "karim.villa"].map(user),
  );
  const acc: Ctx = { userId: ahmed!.id, role: "ACCOUNTANT" };
  const manager: Ctx = { userId: mahmoud!.id, role: "MANAGER" };
  const eng: Ctx = { userId: shaimaa!.id, role: "SITE_ENGINEER", projectIds: [villa.id] };
  const engFlat: Ctx = { userId: youssef!.id, role: "SITE_ENGINEER", projectIds: [flat.id] };
  const client: Ctx = { userId: karim!.id, role: "CLIENT", clientId: villa.clientId, projectIds: [villa.id] };
  void amr;

  for (const p of [villa, flat]) await db.$transaction((tx) => ensureConversations(tx, p.id));

  // ───────── custody ─────────
  const today = todayCairo();
  const ago = (n: number) => (n === 0 ? new Date().toISOString() : `${addDays(today, -n)}T09:30:00.000Z`);
  const spend = async (ctx: Ctx, projectId: string, amount: string, category: string, extra: object, k: number) => {
    let invoiceAssetId: string | null = null;
    if (k > 0) {
      const r = await uploadImage(ctx, {
        data: await receipt(k),
        mime: "image/jpeg",
        kind: "RECEIPT",
        projectId,
        clientMutationId: randomUUID(),
      });
      invoiceAssetId = r.mediaId;
    }
    const r = await custody.recordSpend(ctx, {
      projectId,
      amount,
      category,
      invoiceAssetId,
      clientMutationId: randomUUID(),
      ...extra,
    });
    return r.txId;
  };
  await custody.recordAdvance(acc, { employeeId: shaimaa!.employee!.id, amount: "5000", note: "عهدة الأسبوع" });
  const s1 = await spend(eng, villa.id, "350", "نقل", { note: "نقل رمل وأسمنت للموقع", occurredAt: ago(6) }, 1);
  const s2 = await spend(
    eng,
    villa.id,
    "120",
    "إكراميات",
    { noReceiptReason: "إكرامية عمال التنزيل — مفيش فاتورة", occurredAt: ago(5) },
    0,
  );
  await custody.reviewSpends(acc, { txIds: [s1, s2], decision: "APPROVE" });
  await custody.settle(acc, { employeeId: shaimaa!.employee!.id, note: "تسوية أول الشهر" });
  await spend(eng, villa.id, "900", "عدد وأدوات", { note: "مسامير وبنط وشريط لحام", occurredAt: ago(1) }, 2);
  await spend(eng, villa.id, "85", "أكل وشرب", { noReceiptReason: "مياه للعمال من كشك", occurredAt: ago(0) }, 0);

  await custody.recordAdvance(acc, { employeeId: youssef!.employee!.id, amount: "3000", note: "عهدة شقة الزقازيق" });
  const f1 = await spend(engFlat, flat.id, "2400", "مواد صغيرة", { note: "شكاير جبس ومعجون", occurredAt: ago(4) }, 3);
  await custody.reviewSpends(acc, { txIds: [f1], decision: "APPROVE" });

  // ───────── client finance ─────────
  const transferReceipt = async (k: number) =>
    (
      await uploadFile(acc, {
        data: await receipt(k),
        mime: "image/jpeg",
        fileName: `receipt-${k}.jpg`,
        kind: "RECEIPT",
        clientMutationId: randomUUID(),
      })
    ).mediaId;
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const day = (n: number) => {
    const d = addDays(today, -n);
    return d < yearStart ? yearStart : d;
  };
  const milestones = await db.paymentMilestone.findMany({
    where: { projectId: villa.id },
    orderBy: { sortOrder: "asc" },
    select: { id: true, amount: true },
  });
  if (milestones.length >= 2) {
    const [m1, m2] = milestones as [(typeof milestones)[number], (typeof milestones)[number]];
    const inv1 = await createMilestoneInvoice(acc, { milestoneId: m1.id });
    await issueInvoice(acc, { invoiceId: inv1.invoiceId, issueDate: day(50), dueDate: day(43) });
    await recordPayment(acc, {
      clientId: villa.clientId,
      amount: m1.amount.toFixed(2),
      method: "BANK_TRANSFER",
      reference: "TRX-88213",
      receiptAssetId: await transferReceipt(4),
      receivedAt: day(45),
      clientMutationId: randomUUID(),
    });
    const inv2 = await createMilestoneInvoice(acc, { milestoneId: m2.id });
    await issueInvoice(acc, { invoiceId: inv2.invoiceId, issueDate: day(20), dueDate: day(13) });
    await recordPayment(acc, {
      clientId: villa.clientId,
      amount: "60000",
      method: "INSTAPAY",
      reference: "IP-55120",
      receiptAssetId: await transferReceipt(5),
      receivedAt: day(10),
      clientMutationId: randomUUID(),
    });
  }
  const flatInv = await createManualInvoice(acc, {
    projectId: flat.id,
    lines: [{ description: "دفعة مقدمة — أعمال التأسيس", qty: "1", unitPrice: "45000" }],
  });
  await issueInvoice(acc, { invoiceId: flatInv.invoiceId, issueDate: day(15), dueDate: day(8) });

  await evaluateProject(villa.id);
  await evaluateProject(flat.id);
  const sug = await db.lockSuggestion.findFirst({
    where: { projectId: flat.id, status: "OPEN", rule: "OVERDUE_INVOICE", invoiceId: flatInv.invoiceId },
    select: { id: true },
  });
  await lockPortal(acc, {
    projectId: flat.id,
    invoiceId: flatInv.invoiceId,
    suggestionId: sug?.id ?? null,
    reason: "فاتورة الدفعة المقدمة متأخرة",
    message: "برجاء سداد الدفعة المقدمة عشان نكمل أعمال التأسيس",
    postCard: true,
  });

  // ───────── chat ─────────
  const conv = async (projectId: string, kind: "CLIENT" | "INTERNAL") =>
    (await db.conversation.findUniqueOrThrow({ where: { projectId_kind: { projectId, kind } }, select: { id: true } }))
      .id;
  const say = (ctx: Ctx, conversationId: string, body: string) =>
    sendMessage(ctx, { conversationId, body, clientMutationId: randomUUID() });
  const villaIn = await conv(villa.id, "INTERNAL");
  const villaCl = await conv(villa.id, "CLIENT");
  const flatIn = await conv(flat.id, "INTERNAL");
  await say(manager, villaIn, "يا شيماء، محارة الدور الأول هتخلص إمتى؟");
  await say(eng, villaIn, "إن شاء الله بكرة، فاضل الحمام والمطبخ");
  await say(manager, villaIn, "تمام، ابعتي صور المطبخ أول ما تخلص");
  await say(client, villaCl, "صباح الخير، ممكن أعرف ميعاد بدء السيراميك؟");
  await say(manager, villaCl, "صباح النور يا أستاذ كريم، هنبدأ السيراميك الأسبوع الجاي بعد ما المحارة تنشف");
  await say(engFlat, flatIn, "الجبس وصل والشغل ماشي في الصالة");
  await say(manager, flatIn, "تمام يا يوسف، البوابة مقفولة لحد ما الدفعة المقدمة تتسدد");
  return { seeded: true };
}
