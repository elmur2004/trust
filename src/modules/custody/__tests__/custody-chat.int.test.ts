import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { messagesPage, myConversations } from "@/modules/chat/repo";
import { deleteMessage, editMessage, markRead, postCardInTx, sendMessage } from "@/modules/chat/service";
import { hidePhoto } from "@/modules/media/gallery";
import { readableMedia, uploadImage } from "@/modules/media/service";
import { custodyOverview, myCustody } from "../repo";
import { cancelSpend, correctTx, recordAdvance, recordReturn, recordSpend, reviewSpends, settle } from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code };
  }
};

describe("custody and chats (real Postgres)", () => {
  let acc: Ctx;
  let manager: Ctx;
  let eng: Ctx;
  let engEmpId: string;
  let client: Ctx;
  let sk: Ctx;
  let projectId: string;

  /** balance = Σ APPROVED sign × amount × (correction ? −1 : 1) */
  const ledger = async (employeeId: string) => {
    const acct = await db.custodyAccount.findUniqueOrThrow({ where: { employeeId } });
    const txs = await db.custodyTransaction.findMany({ where: { accountId: acct.id, status: "APPROVED" } });
    const sign = { ADVANCE: 1, SPEND: -1, RETURN: -1, SETTLE: 0 } as const;
    const sum = txs.reduce((s, t) => s + sign[t.type] * Number(t.amount) * (t.reversesTxId ? -1 : 1), 0);
    return { balance: acct.balance.toFixed(2), ledger: sum.toFixed(2) };
  };

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const skId = (await buildUser(db, { role: "STOREKEEPER" })).id;
    const cu = await buildUser(db, { role: "CLIENT" });
    const p = await buildProject(db, {
      members: [
        { userId: engId, role: "SITE_ENGINEER" },
        { userId: cu.id, role: "CLIENT" },
      ],
    });
    projectId = p.project.id;
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: cu.id } });
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    sk = { userId: skId, role: "STOREKEEPER" };
    client = { userId: cu.id, role: "CLIENT", clientId: p.client.id, projectIds: [projectId] };
    engEmpId = (
      await db.employee.create({
        data: {
          userId: engId,
          code: `EMP-C-${randomUUID().slice(0, 6)}`,
          fullName: "مهندس عهدة",
          hireDate: new Date("2026-01-01"),
        },
      })
    ).id;
    await db.conversation.createMany({
      data: [
        { projectId, kind: "CLIENT" },
        { projectId, kind: "INTERNAL" },
      ],
      skipDuplicates: true,
    });
  });

  it("custody: advance, spends (idempotent, receipt rule), bulk review posts cost, correction negates, settle", async () => {
    await recordAdvance(acc, { employeeId: engEmpId, amount: "5000.00" });
    expect((await status(recordAdvance(manager, { employeeId: engEmpId, amount: "10.00" }))).status).toBe(403);
    const photo = await uploadImage(eng, {
      data: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a95" } })
        .jpeg()
        .toBuffer(),
      mime: "image/jpeg",
      kind: "PHOTO",
      projectId,
      clientMutationId: randomUUID(),
    });
    const base = { projectId, category: "نقل", clientMutationId: randomUUID() };
    // a receipt photo or a reason is required
    expect((await status(recordSpend(eng, { ...base, amount: "350.00" }))).code).toBe("VALIDATION");
    const s1 = await recordSpend(eng, { ...base, amount: "350.00", invoiceAssetId: photo.mediaId });
    expect((await recordSpend(eng, { ...base, amount: "350.00", invoiceAssetId: photo.mediaId })).replay).toBe(true);
    const s2 = await recordSpend(eng, {
      projectId,
      category: "أكل وشرب",
      amount: "120.00",
      noReceiptReason: "عربية فول",
      clientMutationId: randomUUID(),
    });
    const s3 = await recordSpend(eng, {
      projectId,
      category: "نقل",
      amount: "80.00",
      noReceiptReason: "توكتوك",
      clientMutationId: randomUUID(),
    });
    await cancelSpend(eng, { txId: s3.txId });
    expect((await myCustody(eng)).pending.map((t) => t.id).sort()).toEqual([s1.txId, s2.txId].sort());
    expect((await status(reviewSpends(acc, { txIds: [s2.txId], decision: "REJECT" }))).status).toBe(422);
    await reviewSpends(acc, { txIds: [s2.txId], decision: "REJECT", reason: "مفيش فاتورة" });
    await reviewSpends(acc, { txIds: [s1.txId, s2.txId], decision: "APPROVE" }); // s2 already decided: skipped
    expect(await db.projectCostEntry.count({ where: { source: "CUSTODY", sourceId: s1.txId } })).toBe(1);
    let l = await ledger(engEmpId);
    expect(l).toEqual({ balance: "4650.00", ledger: "4650.00" });
    // correction: the spend's effect and its cost are negated
    await correctTx(acc, { txId: s1.txId, note: "اتسجلت مرتين" });
    expect((await status(correctTx(acc, { txId: s1.txId, note: "تاني" }))).code).toBe("CUSTODY_NOT_CORRECTABLE");
    const costs = await db.projectCostEntry.findMany({ where: { source: "CUSTODY", sourceId: s1.txId } });
    expect(costs.reduce((s, c) => s + Number(c.amount), 0)).toBe(0);
    await recordReturn(acc, { employeeId: engEmpId, amount: "1000.00" });
    l = await ledger(engEmpId);
    expect(l).toEqual({ balance: "4000.00", ledger: "4000.00" });
    // settle: refused while something is pending
    const p = await recordSpend(eng, {
      projectId,
      category: "نقل",
      amount: "50.00",
      noReceiptReason: "ميكروباص",
      clientMutationId: randomUUID(),
    });
    expect((await status(settle(acc, { employeeId: engEmpId }))).code).toBe("CUSTODY_PENDING");
    await reviewSpends(acc, { txIds: [p.txId], decision: "APPROVE" });
    const st = await settle(acc, { employeeId: engEmpId });
    expect(st.closing).toBe("3950.00");
    expect((await status(settle(acc, { employeeId: engEmpId }))).code).toBe("CUSTODY_NOTHING");
    expect((await custodyOverview(acc)).find((a) => a.employeeId === engEmpId)?.balance).toBe("3950.00");
    await expect(db.custodySettlement.delete({ where: { id: st.settlementId } })).rejects.toThrow(/immutable/);
  });

  it("custody: an engineer only spends on their own sites; nobody sees another's account", async () => {
    const other = await buildProject(db);
    expect(
      (
        await status(
          recordSpend(eng, {
            projectId: other.project.id,
            category: "نقل",
            amount: "10.00",
            noReceiptReason: "x",
            clientMutationId: randomUUID(),
          }),
        )
      ).status,
    ).toBe(403);
    expect((await status(myCustody(acc))).status).toBe(403);
  });

  it("chats: membership rule; internal never reaches the client; edit window; cards fixed; unread counts", async () => {
    const internal = await db.conversation.findUniqueOrThrow({
      where: { projectId_kind: { projectId, kind: "INTERNAL" } },
    });
    const clientConv = await db.conversation.findUniqueOrThrow({
      where: { projectId_kind: { projectId, kind: "CLIENT" } },
    });
    expect((await status(messagesPage(client, internal.id))).status).toBe(403);
    expect((await status(messagesPage(sk, internal.id))).status).toBe(403); // not a member
    await sendMessage(eng, { conversationId: internal.id, body: "المقاول طالب سلفة", clientMutationId: randomUUID() });
    const m = await sendMessage(client, {
      conversationId: clientConv.id,
      body: "إمتى المحارة تخلص؟",
      clientMutationId: randomUUID(),
    });
    const cmid = randomUUID();
    const reply = await sendMessage(manager, {
      conversationId: clientConv.id,
      body: "الأسبوع الجاي إن شاء الله",
      clientMutationId: cmid,
    });
    expect(
      (await sendMessage(manager, { conversationId: clientConv.id, body: "x", clientMutationId: cmid })).replay,
    ).toBe(true);
    // conversation lists are for staff with a chat permission (clients use the lock-aware portal pages)
    expect((await status(myConversations(client))).status).toBe(403);
    const page = await messagesPage(client, clientConv.id);
    expect(JSON.stringify(page)).not.toContain("سلفة");
    expect(page.messages.find((x) => x.id === m.messageId)?.mine).toBe(true);
    expect(Object.keys(page.messages[0]!).sort()).toEqual([
      "attachments",
      "author",
      "body",
      "card",
      "createdAt",
      "deleted",
      "edited",
      "id",
      "mine",
    ]);
    // unread: the engineer has two unread messages in the client chat until reading it
    expect((await myConversations(eng)).find((c) => c.id === clientConv.id)?.unread).toBe(2);
    await markRead(eng, clientConv.id);
    expect((await myConversations(eng)).find((c) => c.id === clientConv.id)?.unread).toBe(0);
    // edit/delete: own within the window; a moderator deletes others; the client cannot touch staff messages
    await editMessage(manager, { messageId: reply.messageId, body: "الأسبوع الجاي" });
    expect((await status(editMessage(client, { messageId: reply.messageId, body: "x" }))).status).toBe(403);
    await db.$executeRaw`UPDATE "Message" SET "createdAt" = now() - interval '1 hour' WHERE "id" = ${m.messageId}`.catch(
      () => undefined,
    );
    await deleteMessage(manager, { messageId: m.messageId, reason: "رسالة مش مناسبة" }); // moderation
    const after = await messagesPage(client, clientConv.id);
    expect(after.messages.find((x) => x.id === m.messageId)).toMatchObject({ deleted: true, body: null });
    // cards are fixed and whitelisted for the client
    const card = await db.$transaction((tx) =>
      postCardInTx(tx, projectId, "CLIENT", acc.userId, {
        type: "invoice_request",
        invoiceNumber: "INV-1",
        open: "100.00",
        internalNote: "عميل صعب",
      }),
    );
    const withCard = await messagesPage(client, clientConv.id);
    expect(withCard.messages.find((x) => x.id === card.id)?.card).toEqual({
      type: "invoice_request",
      invoiceNumber: "INV-1",
      amount: "100.00",
    });
    expect((await status(editMessage(acc, { messageId: card.id, body: "x" }))).status).toBe(403);
    await expect(db.message.delete({ where: { id: card.id } })).rejects.toThrow(/immutable/);
  });

  it("review fixes: settled rows are not corrected; no self-dealing; idempotent cash; audited cancel; chat scope", async () => {
    // a row inside a closed settlement is corrected by a new opposite row, never by a reversal
    const settledAdvance = await db.custodyTransaction.findFirstOrThrow({
      where: { account: { employeeId: engEmpId }, type: "ADVANCE", settlementId: { not: null }, reversesTxId: null },
    });
    expect((await status(correctTx(acc, { txId: settledAdvance.id, note: "غلط في المبلغ" }))).code).toBe(
      "CUSTODY_SETTLED",
    );
    // the accountant never moves, corrects or settles their own custody
    const accEmp = await db.employee.create({
      data: {
        userId: acc.userId,
        code: `EMP-A-${randomUUID().slice(0, 6)}`,
        fullName: "محاسب",
        hireDate: new Date("2026-01-01"),
      },
    });
    expect((await status(recordAdvance(acc, { employeeId: accEmp.id, amount: "100.00" }))).status).toBe(403);
    expect((await status(settle(acc, { employeeId: accEmp.id }))).status).toBe(403);
    // cash moves are idempotent by clientMutationId; zero amounts are refused before the DB
    const cmid = randomUUID();
    const a1 = await recordAdvance(acc, { employeeId: engEmpId, amount: "200.00", clientMutationId: cmid });
    const a2 = await recordAdvance(acc, { employeeId: engEmpId, amount: "200.00", clientMutationId: cmid });
    expect(a2).toEqual({ txId: a1.txId, replay: true });
    expect(await db.custodyTransaction.count({ where: { clientMutationId: cmid } })).toBe(1);
    expect((await status(recordAdvance(acc, { employeeId: engEmpId, amount: "0" }))).status).toBe(422);
    expect(
      (
        await status(
          recordSpend(eng, {
            projectId,
            category: "نقل",
            amount: "0.00",
            noReceiptReason: "x",
            clientMutationId: randomUUID(),
          }),
        )
      ).status,
    ).toBe(422);
    // a cancelled spend is audited
    const sp = await recordSpend(eng, {
      projectId,
      category: "نقل",
      amount: "15.00",
      noReceiptReason: "توكتوك",
      clientMutationId: randomUUID(),
    });
    await cancelSpend(eng, { txId: sp.txId });
    expect(await db.auditLog.count({ where: { action: "custody.cancel", entityId: sp.txId } })).toBe(1);
    const l = await ledger(engEmpId);
    expect(l.balance).toBe(l.ledger); // the projection still matches the ledger

    // chat: a designer lists nothing; mentions keep only people who may open the chat
    const designer: Ctx = { userId: (await buildUser(db, { role: "DESIGNER" })).id, role: "DESIGNER" };
    expect((await status(myConversations(designer))).status).toBe(403);
    const internal = await db.conversation.findUniqueOrThrow({
      where: { projectId_kind: { projectId, kind: "INTERNAL" } },
    });
    const sent = await sendMessage(eng, {
      conversationId: internal.id,
      body: "يا جماعة",
      mentionUserIds: [sk.userId, manager.userId, designer.userId],
      clientMutationId: randomUUID(),
    });
    expect((await db.message.findUniqueOrThrow({ where: { id: sent.messageId } })).mentionUserIds).toEqual([
      manager.userId,
    ]);
    // a photo hidden after it was attached in the client chat disappears for the client
    const clientConv = await db.conversation.findUniqueOrThrow({
      where: { projectId_kind: { projectId, kind: "CLIENT" } },
    });
    const photo = await uploadImage(eng, {
      data: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#795" } })
        .jpeg()
        .toBuffer(),
      mime: "image/jpeg",
      kind: "PHOTO",
      projectId,
      clientMutationId: randomUUID(),
    });
    const withPhoto = await sendMessage(eng, {
      conversationId: clientConv.id,
      body: "صورة المطبخ",
      attachmentIds: [photo.mediaId],
      clientMutationId: randomUUID(),
    });
    expect((await readableMedia(client, photo.mediaId)).id).toBe(photo.mediaId);
    await hidePhoto(manager, { mediaId: photo.mediaId });
    expect([403, 404]).toContain((await status(readableMedia(client, photo.mediaId))).status);
    const page = await messagesPage(client, clientConv.id);
    expect(page.messages.find((x) => x.id === withPhoto.messageId)?.attachments).toEqual([]);
  });
});
