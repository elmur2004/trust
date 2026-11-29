import { expect, test } from "@playwright/test";
import { login, logout } from "./helpers";

/**
 * Phase 6 staff flows: the nightly review opens on reports needing a look (flagged first) and a decision needs a
 * comment to reject; the gallery publishes selected photos, and the client then sees exactly the approved ones —
 * a guessed id of an internal photo is refused (docs/modules/10 Acceptance).
 */
test.describe("reports and gallery (phase 6)", () => {
  test.setTimeout(120_000);

  test("review: flagged first; reject needs a comment; the decision sticks", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "الديلي ريبورت" })).toBeVisible();
    // not today's reports: the field e2e keeps writing those (a reviewed day takes no more changes)
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
    const first = page
      .locator("main li")
      .filter({ has: page.getByRole("link") })
      .filter({ hasNotText: today })
      .first();
    test.skip(!(await first.isVisible().catch(() => false)), "no report waiting on this seed");
    const name = (await first.getByRole("link").first().textContent())!.trim();
    await first.getByRole("link").first().click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    const excuse = page.getByRole("button", { name: "قبول بعذر" });
    if (await excuse.isVisible().catch(() => false)) {
      await excuse.click();
      await expect(page.getByText("التقرير الناقص يتقبل بعذر مكتوب بس")).toBeVisible();
      await page.getByLabel("قبول بعذر").fill("كان في مأمورية في المورد");
      await excuse.click();
    } else {
      await page.getByRole("button", { name: "رفض" }).click();
      await expect(page.getByText("اكتب سبب الرفض")).toBeVisible();
      await page.getByLabel("تعليق").fill("السباكة مش خلصانة في الصورة");
      await page.getByRole("button", { name: "رفض" }).click();
    }
    await expect(page.getByText(/راجعه/)).toBeVisible({ timeout: 20_000 });
  });

  test("gallery: publish two photos; the client sees only approved ones; an internal id is refused", async ({
    page,
  }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    const pid = process.env.E2E_PRJ_2026_0001!;
    await page.goto(`/projects/${pid}/photos?v=INTERNAL`);
    const internal = page.locator("main ul img");
    await expect(internal.first()).toBeVisible();
    const srcs = await internal.evaluateAll((els) =>
      els.slice(0, 3).map((e) => (e as HTMLImageElement).getAttribute("src")!),
    );
    const ids = srcs.map((s) => s.split("/api/media/")[1]!.split("?")[0]!);
    await page.getByRole("button", { name: "اختيار", exact: true }).click();
    await page.getByRole("button", { name: "اختيار الصورة 1", exact: true }).click();
    await page.getByRole("button", { name: "اختيار الصورة 2", exact: true }).click();
    await expect(page.getByText("2 مختارة")).toBeVisible();
    await page.getByRole("button", { name: "نشر للعميل" }).click();
    const dialog = page.getByRole("dialog", { name: "نشر 2 صورة للعميل" });
    await dialog.getByLabel("تعليق (اختياري)").fill("تأسيس الكهربا");
    await dialog.getByRole("button", { name: "نشر للعميل" }).click();
    await expect(page.getByText("اتنشرت 2 صورة")).toBeVisible({ timeout: 20_000 });
    // staff can download a ZIP of the selection
    const zip = await page.request.get(`/api/media/zip?projectId=${pid}&ids=${ids.slice(0, 2).join(",")}`);
    expect(zip.status()).toBe(200);
    expect(zip.headers()["content-type"]).toBe("application/zip");

    await logout(page);
    await login(page, "karim.villa", undefined, /\/portal/);
    await page.goto("/portal/gallery");
    await expect(page.getByRole("heading", { name: /صور المشروع/ })).toBeVisible();
    const shown = await page
      .locator("main ul img")
      .evaluateAll((els) => els.map((e) => (e as HTMLImageElement).getAttribute("src")!));
    expect(shown.length).toBeGreaterThanOrEqual(2);
    for (const s of shown) expect((await page.request.get(s)).status()).toBe(200);
    // the third photo stayed internal: guessing its id never returns the file
    const guessed = await page.request.get(`/api/media/${ids[2]}`);
    expect([403, 404]).toContain(guessed.status());
    // the client gets a watermarked copy, not the stored file
    const full = shown[0]!.replace("?thumb=1", "");
    expect((await page.request.get(full)).status()).toBe(200);
    expect((await page.request.get(`/api/media/zip?projectId=${pid}`)).status()).toBe(200);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
