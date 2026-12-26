/** Second-review fixes: who gets a push, the stream's access check, and sending again after a lost answer. */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import type { SessionCtx } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { setPushSender } from "@/lib/push";
import { GET } from "@/app/api/chat/stream/route";
import { uploadFile } from "@/modules/media/service";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { sendMessage } from "../service";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ requireCtx: async () => who.ctx }));

const settle = () => new Promise((r) => setTimeout(r, 600));

describe("project chats: second review (real Postgres)", () => {
  let manager: Ctx;
  const pushed: string[] = [];

  /** A site with an engineer and a client, both with a phone, and its two chats. */
  const site = async () => {
    const engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const cuId = (await buildUser(db, { role: "CLIENT" })).id;
    const p = await buildProject(db, {
      members: [
        { userId: engId, role: "SITE_ENGINEER" },
        { userId: cuId, role: "CLIENT" },
      ],
    });
    const projectId = p.project.id;
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: cuId } });
    const chat = async (kind: "CLIENT" | "INTERNAL") =>
      (await db.conversation.create({ data: { projectId, kind }, select: { id: true } })).id;
    await db.pushSubscription.create({
      data: { userId: engId, endpoint: `https://push.test/${engId}`, p256dh: "k", auth: "a" },
    });
    const eng: Ctx = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    const client: Ctx = { userId: cuId, role: "CLIENT", clientId: p.client.id, projectIds: [projectId] };
    return { eng, client, projectId, clientChat: await chat("CLIENT"), internal: await chat("INTERNAL") };
  };
  const send = (ctx: Ctx, conversationId: string, body: string | null, extra: Record<string, unknown> = {}) =>
    sendMessage(ctx, { conversationId, body, clientMutationId: randomUUID(), ...extra });
  const pushesTo = async (ctx: Ctx, conversationId: string, userId: string) => {
    pushed.length = 0;
    await send(ctx, conversationId, "رسالة");
    await settle();
    return pushed.filter((id) => id === userId).length;
  };

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    setPushSender(async (sub) => {
      pushed.push(sub.endpoint.split("/").pop()!);
      return { statusCode: 201 };
    });
  });
  afterAll(() => setPushSender(null));
  afterEach(() => vi.useRealTimers());

  it("push goes only to who may open the chat now, whatever their old membership says", async () => {
    const s = await site();
    expect(await pushesTo(manager, s.clientChat, s.eng.userId)).toBe(1);
    await db.user.update({ where: { id: s.eng.userId }, data: { role: "DESIGNER" } });
    expect(await pushesTo(manager, s.clientChat, s.eng.userId)).toBe(0);
    expect(await pushesTo(manager, s.internal, s.eng.userId)).toBe(0);
    await db.user.update({ where: { id: s.eng.userId }, data: { role: "STOREKEEPER" } });
    expect(await pushesTo(manager, s.clientChat, s.eng.userId)).toBe(0);
    expect(await pushesTo(manager, s.internal, s.eng.userId)).toBe(1);
  });

  describe("the live stream checks access again on every heartbeat", () => {
    const open = async (ctx: Ctx, conversationId: string) => {
      const session = await db.session.create({
        data: {
          id: randomUUID(),
          token: randomUUID(),
          userId: ctx.userId,
          expiresAt: new Date(Date.now() + 86_400_000),
          updatedAt: new Date(),
        },
      });
      who.ctx = { ...ctx, sessionId: session.id, mustChangePassword: false, username: null } as SessionCtx;
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const res = await GET(new Request(`http://t/api/chat/stream?conversationId=${conversationId}`), {
        params: Promise.resolve({}),
      });
      const reader = res.body!.getReader();
      const read = async () => {
        const r = await reader.read();
        return r.done ? "closed" : new TextDecoder().decode(r.value).split("\n")[0]!.replace("event: ", "");
      };
      expect(await read()).toBe("ready");
      const beat = async () => {
        await vi.advanceTimersByTimeAsync(25_000);
        return read();
      };
      return { beat, sessionId: session.id, cancel: () => reader.cancel() };
    };

    it("stays open for a member, and closes once they are removed from the site", async () => {
      const s = await site();
      const st = await open(s.eng, s.internal);
      expect(await st.beat()).toBe("ping");
      await db.projectMember.deleteMany({ where: { userId: s.eng.userId } });
      expect(await st.beat()).toBe("closed");
    });

    it("closes for a banned user, a new role and an ended session", async () => {
      for (const change of [
        (id: string) => db.user.update({ where: { id }, data: { banned: true } }),
        (id: string) => db.user.update({ where: { id }, data: { role: "DESIGNER" } }),
        (id: string) => db.session.deleteMany({ where: { userId: id } }),
      ]) {
        const s = await site();
        const st = await open(s.eng, s.clientChat);
        await change(s.eng.userId);
        expect(await st.beat()).toBe("closed");
      }
    });
  });

  describe("sending again after a lost answer", () => {
    const photo = async (ctx: Ctx, projectId: string) =>
      (
        await uploadFile(ctx, {
          kind: "PHOTO",
          mime: "image/jpeg",
          data: await sharp({ create: { width: 30, height: 20, channels: 3, background: "#333" } })
            .jpeg()
            .toBuffer(),
          projectId,
          clientMutationId: randomUUID(),
        })
      ).mediaId;
    const messages = (conversationId: string) =>
      db.message.findMany({
        where: { conversationId },
        orderBy: { createdAt: "asc" },
        select: { id: true, body: true, mentionUserIds: true, media: { select: { id: true } } },
      });

    it("a photo added before sending again goes alone: the text is there once", async () => {
      const s = await site();
      const first = randomUUID();
      const a = await photo(s.eng, s.projectId);
      const body = "السباكة خلصت @المدير";
      const one = { body, attachmentIds: [a], mentionUserIds: [manager.userId] };
      await send(s.eng, s.internal, body, { ...one, clientMutationId: first });
      const b = await photo(s.eng, s.projectId);
      await send(s.eng, s.internal, body, { ...one, attachmentIds: [a, b], retryOf: [first] });
      const rows = await messages(s.internal);
      expect(rows.map((m) => [m.body, m.media.map((x) => x.id), m.mentionUserIds.length])).toEqual([
        [body, [a], 1],
        [null, [b], 0],
      ]);
    });

    it("nothing new is a replay; changed words are sent; a first try that never arrived is sent whole", async () => {
      const s = await site();
      const first = randomUUID();
      const sent = await send(s.eng, s.internal, "تمام", { clientMutationId: first });
      const again = await send(s.eng, s.internal, "تمام", { retryOf: [first] });
      expect(again).toMatchObject({ messageId: sent.messageId, replay: true });
      await send(s.eng, s.internal, "تمام يا ريس", { retryOf: [first] });
      await send(s.eng, s.internal, "مساء الخير", { retryOf: [randomUUID()] });
      // another person's mutation id drops nothing
      await send(manager, s.internal, "تمام", { retryOf: [first] });
      expect((await messages(s.internal)).map((m) => m.body)).toEqual(["تمام", "تمام يا ريس", "مساء الخير", "تمام"]);
    });
  });
});
