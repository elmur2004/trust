import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { login, takeSitePhoto } from "./helpers";

/**
 * Phase 6 acceptance at 390 px with mocked GPS and Chromium's fake camera: tasks appear only after check-in, a task
 * is finished with a photo, the report is written before check-out, and 30 photos taken offline all arrive once —
 * no duplicates — after reconnecting (docs/modules/10 Acceptance).
 */
const VILLA = { latitude: 30.144621, longitude: 31.628371 };

test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  permissions: ["geolocation", "camera"],
});

async function checkIn(page: Page) {
  // the today card loads after the page: wait for whichever button it shows
  const out = page.getByRole("button", { name: "تشيك أوت" });
  await expect(out.or(page.getByRole("button", { name: "تشيك إن" }))).toBeVisible({ timeout: 30_000 });
  if (await out.isVisible()) return;
  await page.getByRole("button", { name: "تشيك إن" }).click();
  const picker = page.getByRole("dialog", { name: "اختار الموقع" });
  if (await picker.isVisible().catch(() => false)) await picker.getByRole("button", { name: /فيلا الشروق/ }).click();
  const sheet = page.getByRole("dialog", { name: "تشيك إن" });
  await sheet.getByRole("button", { name: "صوّر سيلفي" }).click({ timeout: 45_000 });
  await takeSitePhoto(page, sheet, { ...VILLA, latitude: VILLA.latitude + 10 / 111_195 });
  await expect(page.getByText("أنت في الموقع")).toBeVisible({ timeout: 30_000 });
}

test.describe("tasks, report and photos @390px (phase 6)", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  test("tasks after check-in → done with a photo → report → check-out", async ({ page, context }) => {
    await context.setGeolocation({ latitude: VILLA.latitude + 20 / 111_195, longitude: VILLA.longitude, accuracy: 10 });
    await login(page, "shaimaa", undefined, /\/field$/);
    await checkIn(page);

    await page.goto("/field/tasks");
    // the seeded daily template creates today's cleaning task on first read
    const card = page.getByRole("listitem").filter({ hasText: "تنظيف الموقع آخر اليوم" });
    await expect(card).toBeVisible({ timeout: 20_000 });
    // a day whose report was already reviewed (an earlier run on the same seed) shows no actions at all
    // the list kept on the phone shows first (still closed after an earlier check-out), then the server's
    const reviewedChip = page.getByText(/^التقرير (اتقبل|اترفض)$/).first();
    await expect(card.getByRole("button").first().or(reviewedChip)).toBeVisible({ timeout: 20_000 });
    const dayReviewed = await reviewedChip.isVisible();
    test.skip(dayReviewed, "today's report on this seed is already reviewed; the day is frozen");
    if (
      await card
        .getByRole("button", { name: "رجّعها" })
        .isVisible()
        .catch(() => false)
    ) {
      await card.getByRole("button", { name: "رجّعها" }).click();
      await expect(card.getByRole("button", { name: "خلصت" })).toBeVisible({ timeout: 20_000 });
    }
    await card.getByRole("button", { name: "خلصت" }).click();
    const sheet = page.getByRole("dialog", { name: "خلصت" });
    // finishing without a photo is refused on the phone already (a reopened task keeps its earlier photos)
    if (await sheet.getByText(/· 0 صورة/).isVisible()) {
      await sheet.getByRole("button", { name: "تسجيل" }).click();
      await expect(sheet.getByText("لازم صورة واحدة على الأقل")).toBeVisible();
    }
    await sheet.getByRole("button", { name: "صوّر" }).first().click();
    await sheet.getByRole("button", { name: "صوّر", exact: true }).last().click({ timeout: 45_000 });
    await expect(sheet.getByText(/· (صورة واحدة|صورتين|[1-9]\d* صور)/)).toBeVisible();
    await sheet.getByRole("button", { name: "تسجيل" }).click();
    // done: the only action left is "رجّعها" (the server accepted the photo and the completion)
    await expect(card.getByRole("button", { name: "رجّعها" })).toBeVisible({ timeout: 30_000 });

    // the report, then check-out
    await card.page().getByRole("link", { name: "تقرير النهارده" }).first().click();
    await expect(page.getByRole("heading", { name: "تقرير اليوم" })).toBeVisible();
    const reviewedNote = page.getByText("التقرير اتراجع ومينفعش يتعدل");
    await expect(reviewedNote.or(page.getByLabel("إيه اللي اتعمل النهارده"))).toBeVisible({ timeout: 20_000 });
    const reviewed = await reviewedNote.isVisible();
    if (!reviewed) {
      await page.getByLabel("إيه اللي اتعمل النهارده").fill("خلصنا تنظيف الموقع");
      await page.getByLabel("عدد الصنايعية في الموقع").fill("5");
      await page.getByRole("button", { name: /إرسال التقرير|تحديث التقرير/ }).click();
      await expect(page).toHaveURL(/\/field$/, { timeout: 20_000 });
    } else await page.goto("/field");

    await context.setGeolocation({ latitude: VILLA.latitude + 15 / 111_195, longitude: VILLA.longitude, accuracy: 10 });
    await page.getByRole("button", { name: "تشيك أوت" }).click();
    const out = page.getByRole("dialog", { name: "تشيك أوت" });
    await takeSitePhoto(page, out, { ...VILLA, latitude: VILLA.latitude + 15 / 111_195 });
    await expect(page.getByRole("button", { name: "تشيك إن" })).toBeVisible({ timeout: 30_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("30 photos taken offline arrive once after reconnecting", async ({ page, context }) => {
    await context.setGeolocation({ latitude: VILLA.latitude + 10 / 111_195, longitude: VILLA.longitude, accuracy: 10 });
    await login(page, "shaimaa", undefined, /\/field$/);
    await checkIn(page);
    await page.goto("/field/photos");
    await expect(page.getByRole("heading", { name: "صور الموقع" })).toBeVisible();
    const shoot = page.getByRole("button", { name: "صوّر", exact: true });
    await expect(shoot).toBeEnabled({ timeout: 45_000 }); // the camera stream is live

    // the count is the site's photos of the day, so it starts from what earlier tests already sent
    const count = page.getByTestId("photo-count");
    const before = Number((await count.innerText()).match(/\d+/)![0]);

    // the network really goes: the page stays usable, and what was queued leaves by itself when it returns
    await context.setOffline(true);
    for (let k = 1; k <= 3; k++) {
      await shoot.click();
      await expect(count).toContainText(String(before + k));
    }
    await expect(page.getByRole("button", { name: "قيد الإرسال (3)" })).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByRole("button", { name: /قيد الإرسال|محتاج تدخل/ })).toBeHidden({ timeout: 15_000 });

    const since = new Date();
    // no signal for uploads (browser-level offline would also drop the dev server's HMR socket and reload the page)
    await page.route("**/api/v1/field/media", (r) => r.abort("internetdisconnected"));
    for (let k = 1; k <= 30; k++) {
      await shoot.click({ timeout: 45_000 });
      await expect(count).toContainText(String(before + k + 3));
    }
    await expect(page.getByRole("button", { name: "قيد الإرسال (30)" })).toBeVisible(); // the outbox pill
    // the signal comes back
    await page.unroute("**/api/v1/field/media");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByRole("button", { name: "قيد الإرسال (30)" })).toBeHidden({ timeout: 10_000 }); // at once
    await expect(page.getByRole("button", { name: /قيد الإرسال|محتاج تدخل/ })).toBeHidden({ timeout: 120_000 });

    const c = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL });
    await c.connect();
    const { rows } = await c.query<{ n: string; distinct: string }>(
      `SELECT count(*) AS n, count(DISTINCT "clientMutationId") AS distinct FROM "MediaAsset" m
       JOIN "user" u ON u.id = m."uploadedById" WHERE u.username = 'shaimaa' AND m."createdAt" >= $1 AND m.kind = 'PHOTO'`,
      [since],
    );
    await c.end();
    expect(Number(rows[0]!.n)).toBe(30);
    expect(Number(rows[0]!.distinct)).toBe(30);

    // leave the site as found: today's report exists (previous test), so check-out goes through
    await page.goto("/field");
    await context.setGeolocation({ latitude: VILLA.latitude + 12 / 111_195, longitude: VILLA.longitude, accuracy: 10 });
    await page.getByRole("button", { name: "تشيك أوت" }).click();
    const out = page.getByRole("dialog", { name: "تشيك أوت" });
    await takeSitePhoto(page, out, { ...VILLA, latitude: VILLA.latitude + 12 / 111_195 });
    await expect(page.getByRole("button", { name: "تشيك إن" })).toBeVisible({ timeout: 30_000 });
  });
});
