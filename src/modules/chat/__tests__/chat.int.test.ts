import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { setPushSender } from "@/lib/push";
import { projectPhotos, publishToClient } from "@/modules/media/gallery";
import { readableMedia, uploadFile } from "@/modules/media/service";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { messagesPage, myConversations, unreadCounts } from "../repo";
import { deleteMessage, markRead, postPaymentRequest, sendMessage, setMuted } from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code };
  }
};

const pdf = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF");
const jpeg = () =>
  sharp({ create: { width: 40, height: 30, channels: 3, background: "#a95" } })
    .jpeg()
    .toBuffer();

describe("project chats (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let acc: Ctx;
  let eng: Ctx;
  let client: Ctx;
  let projectId: string;
  let projectName: string;
  let clientChat: string;
  let internal: string;
  const pushed: { userId: string; url?: string }[] = [];

  const send = (ctx: Ctx, conversationId: string, body: string, extra: Record<string, unknown> = {}) =>
    sendMessage(ctx, { conversationId, body, clientMutationId: randomUUID(), ...extra });
  const rows = (userId: string, type: string) =>
    db.notification.findMany({ where: { userId, type }, orderBy: { createdAt: "asc" } });
  const file = (ctx: Ctx, kind: "PHOTO" | "DOCUMENT", data: Buffer, mime: string, fileName: string) =>
    uploadFile(ctx, { kind, data, mime, fileName, projectId, clientMutationId: randomUUID() });
  const pushesTo = (userId: string) => pushed.filter((p) => p.userId === userId).length;
  const settle = () => new Promise((r) => setTimeout(r, 400));

  beforeAll(async () => {
    const make = async (role: Ctx["role"], name: string) => (await buildUser(db, { role, name })).id;
    owner = { userId: await make("OWNER", "صاحب الشركة"), role: "OWNER" };
    manager = { userId: await make("MANAGER", "المدير"), role: "MANAGER" };
    acc = { userId: await make("ACCOUNTANT", "المحاسبة"), role: "ACCOUNTANT" };
    const engId = await make("SITE_ENGINEER", "م. كريم");
    const cuId = await make("CLIENT", "أستاذة هالة");
    const p = await buildProject(db, {
      members: [
        { userId: engId, role: "SITE_ENGINEER" },
        { userId: cuId, role: "CLIENT" },
      ],
    });
    projectId = p.project.id;
    projectName = p.project.name;
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: cuId } });
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    client = { userId: cuId, role: "CLIENT", clientId: p.client.id, projectIds: [projectId] };
    await db.conversation.createMany({
      data: [
        { projectId, kind: "CLIENT" },
        { projectId, kind: "INTERNAL" },
      ],
    });
    const convs = await db.conversation.findMany({ where: { projectId } });
    clientChat = convs.find((c) => c.kind === "CLIENT")!.id;
    internal = convs.find((c) => c.kind === "INTERNAL")!.id;
    // every user has one phone
    for (const userId of [owner.userId, manager.userId, acc.userId, engId, cuId])
      await db.pushSubscription.create({
        data: { userId, endpoint: `https://push.test/${userId}`, p256dh: "k", auth: "a" },
      });
    setPushSender(async (sub, payload) => {
      pushed.push({ userId: sub.endpoint.split("/").pop()!, url: (JSON.parse(payload) as { url?: string }).url });
      return { statusCode: 201 };
    });
  });
  afterAll(() => setPushSender(null));

  it("a client's message gives the office one notification per chat until read, and a push", async () => {
    pushed.length = 0;
    await send(client, clientChat, "إمتى المحارة تخلص؟");
    await send(client, clientChat, "ومتى السيراميك؟");
    for (const u of [owner, manager, acc]) {
      const n = await rows(u.userId, "chat.client_message");
      expect(n).toHaveLength(1);
      expect(n[0]!.url).toBe(`/chats/${clientChat}`);
      expect(n[0]!.pushedAt).not.toBeNull(); // pushed now, never again by the worker
    }
    await vi.waitFor(() => expect(pushesTo(manager.userId)).toBe(2));
    expect(pushesTo(client.userId)).toBe(0);
    await markRead(manager, clientChat);
    expect((await rows(manager.userId, "chat.client_message"))[0]!.readAt).not.toBeNull();
    await send(client, clientChat, "تالت رسالة");
    expect(await rows(manager.userId, "chat.client_message")).toHaveLength(2);
    expect(await rows(owner.userId, "chat.client_message")).toHaveLength(1);
    // a staff reply writes no office notification
    await send(eng, clientChat, "بكرة إن شاء الله");
    expect(await rows(acc.userId, "chat.client_message")).toHaveLength(1);
  });

  it("chat push respects the preference and the mute; muted chats still count as unread", async () => {
    await db.notificationPreference.create({
      data: { userId: owner.userId, type: "chat", inApp: true, push: false },
    });
    await setMuted(acc, { conversationId: clientChat, muted: true });
    await markRead(acc, clientChat);
    await db.conversationMember.updateMany({ data: { lastSeenAt: null } }); // nobody is watching the chat now
    pushed.length = 0;
    await send(client, clientChat, "حد هنا؟");
    await vi.waitFor(() => expect(pushesTo(manager.userId)).toBe(1));
    await settle();
    expect(pushesTo(owner.userId)).toBe(0);
    expect(pushesTo(acc.userId)).toBe(0);
    expect((await unreadCounts(acc)).conversations[clientChat]).toBe(1);
    expect((await messagesPage(acc, clientChat)).muted).toBe(true);
    await setMuted(acc, { conversationId: clientChat, muted: false });
    expect((await messagesPage(acc, clientChat)).muted).toBe(false);
    await db.notificationPreference.deleteMany({});
  });

  it("the office's default turns chat push off, except for whoever chose it", async () => {
    const value = { chat: { inApp: true, push: false } };
    await db.setting.upsert({
      where: { key: "notifications.defaults" },
      update: { value },
      create: { key: "notifications.defaults", value },
    });
    await db.notificationPreference.create({
      data: { userId: manager.userId, type: "chat", inApp: true, push: true },
    });
    await db.conversationMember.updateMany({ data: { lastSeenAt: null } });
    pushed.length = 0;
    await send(client, clientChat, "في حد في المكتب؟");
    await vi.waitFor(() => expect(pushesTo(manager.userId)).toBeGreaterThan(0));
    await settle();
    expect(pushesTo(owner.userId)).toBe(0);
    expect(pushesTo(eng.userId)).toBe(0);
    await db.notificationPreference.deleteMany({});
    await db.setting.delete({ where: { key: "notifications.defaults" } });
    await markRead(manager, clientChat);
  });

  it("a mention notifies the person, only if they may open the chat", async () => {
    pushed.length = 0;
    await db.conversationMember.updateMany({ data: { lastSeenAt: null } });
    const page = await messagesPage(client, clientChat);
    expect(page.members.map((m) => m.name)).toEqual(expect.arrayContaining(["المدير", "م. كريم", "المحاسبة"]));
    expect(page.members.map((m) => m.name)).not.toContain("أستاذة هالة"); // never yourself
    expect(Object.keys(page.members[0]!).sort()).toEqual(["id", "name", "role"]);
    const internalPage = await messagesPage(eng, internal);
    expect(internalPage.members.map((m) => m.name)).not.toContain("أستاذة هالة");
    await send(eng, internal, "@المدير بص على الحمام", { mentionUserIds: [manager.userId, client.userId] });
    expect((await rows(manager.userId, "chat.mention")).map((r) => r.url)).toEqual([`/chats/${internal}`]);
    expect(await rows(client.userId, "chat.mention")).toHaveLength(0);
    await send(manager, clientChat, "@أستاذة هالة تمام", { mentionUserIds: [client.userId] });
    expect((await rows(client.userId, "chat.mention")).map((r) => r.url)).toEqual([`/projects/${projectId}/chat`]);
    await markRead(client, clientChat);
    expect((await rows(client.userId, "chat.mention"))[0]!.readAt).not.toBeNull();
  });

  it("read state: staff see who read; the client only that it was seen", async () => {
    const m = await send(manager, clientChat, "الدفعة وصلت");
    const before = await messagesPage(manager, clientChat);
    const at = before.messages.find((x) => x.id === m.messageId)!.createdAt;
    const readers = (p: typeof before) => p.reads.filter((r) => r.at >= at).map((r) => r.name);
    expect(readers(before)).toEqual([]);
    await markRead(client, clientChat);
    expect(readers(await messagesPage(manager, clientChat))).toEqual(["أستاذة هالة"]);
    const q = await send(client, clientChat, "شكرا");
    const asClient = await messagesPage(client, clientChat);
    const qAt = asClient.messages.find((x) => x.id === q.messageId)!.createdAt;
    expect(asClient.reads.filter((r) => r.at >= qAt)).toEqual([]);
    await markRead(eng, clientChat);
    const seen = (await messagesPage(client, clientChat)).reads;
    expect(seen).toHaveLength(1);
    expect(seen[0]!.name).toBeNull();
    expect(seen[0]!.at >= qAt).toBe(true);
  });

  it("files: client sends photos and documents in their own chat, up to 5, never while locked", async () => {
    const doc = await file(client, "DOCUMENT", pdf, "application/pdf", "إيصال التحويل.pdf");
    const photo = await file(client, "PHOTO", await jpeg(), "image/jpeg", "crack.jpg");
    const sent = await send(client, clientChat, "", { body: null, attachmentIds: [doc.mediaId, photo.mediaId] });
    const got = (await messagesPage(manager, clientChat)).messages.find((x) => x.id === sent.messageId)!;
    expect(got.attachments).toEqual(
      expect.arrayContaining([
        { id: doc.mediaId, name: "إيصال التحويل.pdf", size: pdf.byteLength, image: false },
        expect.objectContaining({ id: photo.mediaId, image: true, name: null }),
      ]),
    );
    expect((await readableMedia(client, doc.mediaId)).id).toBe(doc.mediaId);
    expect((await readableMedia(manager, doc.mediaId)).id).toBe(doc.mediaId);
    expect((await readableMedia(eng, doc.mediaId)).id).toBe(doc.mediaId);
    // never in the gallery, never publishable
    expect((await projectPhotos(manager, projectId)).map((x) => x.id)).not.toContain(photo.mediaId);
    expect((await status(publishToClient(manager, { projectId, mediaIds: [photo.mediaId] }))).status).not.toBe(200);
    // not the internal chat
    const other = await file(client, "PHOTO", await jpeg(), "image/jpeg", "a.jpg");
    expect((await status(send(client, internal, "x", { attachmentIds: [other.mediaId] }))).status).toBe(403);
    const six = [];
    for (let i = 0; i < 6; i++) six.push((await file(eng, "DOCUMENT", pdf, "application/pdf", `${i}.pdf`)).mediaId);
    expect((await status(send(eng, internal, "x", { attachmentIds: six }))).status).toBe(422);
    await send(eng, internal, "x", { attachmentIds: six.slice(0, 5) });
    // someone else's upload is refused
    const theirs = await file(manager, "DOCUMENT", pdf, "application/pdf", "m.pdf");
    expect((await status(send(client, clientChat, "x", { attachmentIds: [theirs.mediaId] }))).status).toBe(422);
  });

  it("older messages load with a before cursor", async () => {
    const all: string[] = [];
    for (let i = 0; i < 7; i++) all.push((await send(eng, internal, `رسالة ${i}`)).messageId);
    const last = await messagesPage(eng, internal, { take: 3 });
    expect(last.messages.map((m) => m.id)).toEqual(all.slice(-3));
    expect(last.hasMore).toBe(true);
    const older = await messagesPage(eng, internal, { take: 3, before: last.messages[0]!.id });
    expect(older.messages.map((m) => m.id)).toEqual(all.slice(1, 4));
    let cursor = older.messages[0]!.id;
    let page = older;
    while (page.hasMore) {
      page = await messagesPage(eng, internal, { take: 3, before: cursor });
      cursor = page.messages[0]!.id;
    }
    expect(page.messages[0]!.id).not.toBe(all[1]);
    // one message again (an edit or a delete of an old one)
    expect((await messagesPage(eng, internal, { only: all[0]! })).messages.map((m) => m.id)).toEqual([all[0]]);
    // a cursor from another chat gives nothing from it
    expect((await messagesPage(client, clientChat, { only: all[0]! })).messages).toEqual([]);
  });

  it("owner and manager delete an inappropriate message with a reason, audited", async () => {
    const m = await send(client, clientChat, "كلام مش لائق");
    const note = async () =>
      (await db.notification.findMany({ where: { userId: owner.userId, type: "chat.client_message" } })).map(
        (n) => n.body,
      );
    expect((await status(deleteMessage(manager, { messageId: m.messageId }))).status).toBe(422);
    expect((await status(deleteMessage(eng, { messageId: m.messageId, reason: "مش لائق" }))).status).toBe(403);
    await deleteMessage(manager, { messageId: m.messageId, reason: "ألفاظ مش لائقة" });
    const after = (await messagesPage(client, clientChat)).messages.find((x) => x.id === m.messageId)!;
    expect(after).toMatchObject({ deleted: true, body: null });
    expect(await note()).not.toContain("كلام مش لائق");
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "chat.delete", entityId: m.messageId } });
    expect(JSON.stringify(log.after)).toContain("ألفاظ مش لائقة");
    expect((await messagesPage(manager, clientChat)).me.canModerate).toBe(true);
    expect((await messagesPage(eng, clientChat)).me.canModerate).toBe(false);
  });

  it("/chats lists every chat with unread counts and searches by project or client", async () => {
    await db.conversationMember.deleteMany({ where: { userId: owner.userId } });
    const list = await myConversations(owner, { q: projectName });
    expect(list.map((c) => c.id).sort()).toEqual([clientChat, internal].sort());
    const c = list.find((x) => x.id === clientChat)!;
    expect(c.unread).toBeGreaterThan(0);
    const counts = await unreadCounts(owner);
    expect(counts.conversations[clientChat]).toBe(c.unread);
    expect(counts.projects[projectId]).toBe(list.reduce((s, x) => s + x.unread, 0));
    expect(counts.total).toBeGreaterThanOrEqual(counts.projects[projectId]!);
    expect((await myConversations(owner, { q: c.clientName })).map((x) => x.id)).toContain(clientChat);
    expect(await myConversations(owner, { q: "مفيش حاجة بالاسم ده" })).toEqual([]);
    // the client counts their own chat only; a designer nothing
    expect(Object.keys((await unreadCounts(client)).conversations)).not.toContain(internal);
    expect((await unreadCounts({ userId: owner.userId, role: "DESIGNER" })).total).toBe(0);
    // a finished project stays listed while something in it is unread
    const old = await db.project.create({
      data: { code: "PRJ-T-OLD", name: "موقع ملغي", clientId: client.clientId!, lat: "30.1", lng: "31.6" },
    });
    const conv = await db.conversation.create({ data: { projectId: old.id, kind: "INTERNAL" } });
    await send(manager, conv.id, "آخر كلام");
    await db.project.update({ where: { id: old.id }, data: { status: "CANCELLED" } });
    expect((await myConversations(owner)).map((x) => x.id)).toContain(conv.id);
    await markRead(owner, conv.id);
    expect((await myConversations(owner)).map((x) => x.id)).not.toContain(conv.id);
  });

  it("payment request card: open amount, client told, and it is there once the lock is lifted", async () => {
    const inv = await db.invoice.create({
      data: {
        projectId,
        clientId: client.clientId!,
        number: `INV-T-${randomUUID().slice(0, 6)}`,
        subtotal: "1000.00",
        total: "1000.00",
        createdById: acc.userId,
      },
    });
    const line = { description: "دفعة", qty: "1", unitPrice: "1000", lineTotal: "1000.00" };
    await db.invoiceLine.create({ data: { invoiceId: inv.id, ...line } });
    await db.invoice.update({
      where: { id: inv.id },
      data: {
        status: "ISSUED",
        issueDate: new Date("2026-12-01T00:00:00Z"),
        dueDate: new Date("2026-12-08T00:00:00Z"),
        billToNameSnapshot: "أستاذة هالة",
      },
    });
    const r = await db.$transaction((tx) => postPaymentRequest(tx, acc.userId, inv.id));
    expect((await rows(client.userId, "invoice.payment_request")).map((n) => n.url)).toEqual([
      `/projects/${projectId}/chat`,
    ]);
    const lock = await db.portalLock.create({
      data: { projectId, rule: "MANUAL", invoiceId: inv.id, lockedById: acc.userId },
    });
    expect((await status(messagesPage(client, clientChat))).status).toBe(423);
    expect((await unreadCounts(client)).total).toBe(0);
    await db.portalLock.update({
      where: { id: lock.id },
      data: { releasedAt: new Date(), releasedById: acc.userId, releaseReason: "اتسدد" },
    });
    const card = (await messagesPage(client, clientChat)).messages.find((x) => x.id === r.messageId)!.card;
    expect(card).toEqual({ type: "invoice_request", invoiceNumber: inv.number, amount: "1000.00" });
    const draft = await db.invoice.create({
      data: {
        projectId,
        clientId: client.clientId!,
        status: "DRAFT",
        subtotal: "5.00",
        total: "5.00",
        createdById: acc.userId,
      },
    });
    await db.invoiceLine.create({
      data: { invoiceId: draft.id, description: "x", qty: "1", unitPrice: "5", lineTotal: "5.00" },
    });
    expect((await status(db.$transaction((tx) => postPaymentRequest(tx, acc.userId, draft.id)))).status).toBe(422);
  });
});
