/** Push for every signed-in user, and links that fit the reader's role (docs/modules/11 "Notifications"). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { setPushSender } from "@/lib/push";
import { buildUser } from "@/test/fixtures/users";
import { myNotifications, pushPending } from "../inbox";
import { subscribePush, testPush, unsubscribePush } from "../push";
import { notifyUsers } from "../service";

const keys = { p256dh: "p256dh-key-0123456789", auth: "auth-secret" };
const endpoint = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;

describe("push subscriptions (real Postgres)", () => {
  let manager: Ctx, eng: Ctx, client: Ctx;
  const sent: { endpoint: string; payload: { title: string; url?: string } }[] = [];
  beforeAll(async () => {
    const u = async (role: Ctx["role"]): Promise<Ctx> => ({ userId: (await buildUser(db, { role })).id, role });
    [manager, eng, client] = [await u("MANAGER"), await u("SITE_ENGINEER"), await u("CLIENT")];
    setPushSender(async (sub, payload) => {
      sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
      return { statusCode: 201 };
    });
  });
  afterAll(() => setPushSender(null));

  it("the office and the client subscribe too; repeating it writes nothing new", async () => {
    for (const c of [manager, client]) {
      await subscribePush(c, { endpoint: endpoint(c.role), keys });
      await subscribePush(c, { endpoint: endpoint(c.role), keys });
    }
    expect(await db.pushSubscription.count({ where: { userId: { in: [manager.userId, client.userId] } } })).toBe(2);
    expect(await db.auditLog.count({ where: { entityType: "PushSubscription", actorId: manager.userId } })).toBe(1);
  });

  it("only real push services are accepted", async () => {
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://evil.example/x"]) {
      const e = await subscribePush(manager, { endpoint: bad, keys }).catch((x) => toProblem(x));
      expect(e).toMatchObject({ status: 422 });
    }
  });

  it("signing in with another account on the same phone moves the phone to them", async () => {
    await subscribePush(eng, { endpoint: endpoint("phone"), keys });
    await subscribePush(manager, { endpoint: endpoint("phone"), keys });
    expect(await db.pushSubscription.findUnique({ where: { endpoint: endpoint("phone") } })).toMatchObject({
      userId: manager.userId,
      disabledAt: null,
    });
    // the engineer can't switch off a phone that is no longer theirs
    await unsubscribePush(eng, endpoint("phone"));
    expect((await db.pushSubscription.findUnique({ where: { endpoint: endpoint("phone") } }))!.disabledAt).toBeNull();
    await unsubscribePush(manager, endpoint("phone"));
    expect(
      (await db.pushSubscription.findUnique({ where: { endpoint: endpoint("phone") } }))!.disabledAt,
    ).not.toBeNull();
  });

  it("the test message says whether anything went out", async () => {
    expect(await testPush(manager)).toEqual({ sent: 1 });
    expect(await testPush(eng)).toEqual({ sent: 0 });
  });

  it("one event for the engineer, the manager and the client opens the right page for each", async () => {
    sent.length = 0;
    await subscribePush(eng, { endpoint: endpoint("eng"), keys });
    await db.$transaction((tx) =>
      notifyUsers(tx, [manager.userId, eng.userId, client.userId], {
        type: "chat.message",
        title: "رسالة جديدة",
        url: "/projects/p1/chat",
      }),
    );
    await pushPending();
    const url = (n: string) => sent.find((s) => s.endpoint === endpoint(n))?.payload.url;
    expect([url("MANAGER"), url("eng"), url("CLIENT")]).toEqual([
      "/projects/p1/chat",
      "/field/chat?project=p1",
      "/portal/p1/chat",
    ]);
    expect((await myNotifications(eng)).items[0]).toMatchObject({ url: "/field/chat?project=p1", read: false });
  });
});
