/** "المزيد" offers only what the person can open (review complete-b#2: phone setup is for who checks in). */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/auth/permissions";

const who = vi.hoisted(() => ({ role: "DESIGNER" }));
vi.mock("@/lib/auth/session", () => ({
  requireCtx: async () => ({ userId: "u", role: who.role, name: "x", username: "x" }),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/modules/chat/components/unread-badge", () => ({ UnreadBadge: () => null }));
vi.mock("../more-actions", () => ({ MoreActions: () => null }));
vi.mock("@/lib/i18n/metadata", () => ({ titleFrom: () => async () => ({}) }));

import FieldMore from "../page";

const links = async (role: Role) => {
  who.role = role;
  return renderToStaticMarkup(await FieldMore());
};

describe("the more page", () => {
  it("offers phone setup to who checks in, not to a designer", async () => {
    expect(await links("SITE_ENGINEER")).toContain('href="/field/onboarding"');
    expect(await links("STOREKEEPER")).toContain('href="/field/onboarding"');
    const designer = await links("DESIGNER");
    expect(designer).not.toContain('href="/field/onboarding"');
    // notifications are still turned on there
    expect(designer).toContain('href="/field/notifications"');
  });
});
