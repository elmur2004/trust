/** The chosen language is saved on the account and comes back with it on the next device. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { signIn } from "@/test/auth";
import { testHeaders, asRequest } from "@/test/next-headers";
import { buildUser, TEST_PASSWORD } from "@/test/fixtures/users";
import { setLocaleAction, syncLocaleAction } from "../actions";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", async () => {
  const { testHeaders } = await import("@/test/next-headers");
  return {
    headers: async () => testHeaders.current,
    cookies: async () => ({ set: (name: string, value: string) => void jar.set(name, value), get: () => undefined }),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("language", () => {
  beforeEach(() => jar.clear());

  it("choosing saves cookie and account; signing in elsewhere brings it back", async () => {
    const user = await buildUser(db, { role: "MANAGER" });
    asRequest((await signIn(user.username, TEST_PASSWORD)).cookie!);
    await setLocaleAction({ locale: "en" });
    expect(jar.get("locale")).toBe("en");
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).locale).toBe("en");

    jar.clear(); // a new phone
    await syncLocaleAction();
    expect(jar.get("locale")).toBe("en");
    expect(testHeaders.current.get("cookie")).toBeTruthy();
  });

  it("signed out, nothing is changed", async () => {
    asRequest(null);
    await syncLocaleAction();
    expect(jar.size).toBe(0);
  });
});
