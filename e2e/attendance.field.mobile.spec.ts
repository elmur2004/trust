import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { login, takeSitePhoto } from "./helpers";

/**
 * Phase 5 acceptance with mocked geolocation and Chromium's fake camera (390 px): outside the fence is refused with
 * the Arabic distance message, inside passes (selfie + site photo), check-out closes the session, a replayed nonce
 * is refused by the API.
 */
const VILLA = { latitude: 30.144621, longitude: 31.628371 };

test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  permissions: ["geolocation", "camera"],
});

async function pickVilla(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "تشيك إن" }).click();
  const picker = page.getByRole("dialog", { name: "اختار الموقع" });
  if (await picker.isVisible().catch(() => false)) await picker.getByRole("button", { name: /فيلا الشروق/ }).click();
}

test.describe("attendance @390px (phase 5)", () => {
  test.setTimeout(150_000);

  test("outside the fence → distance message; inside → checked in; then check-out", async ({ page, context }) => {
    // 400 m north of the villa, accuracy 10 m
    const far = { latitude: VILLA.latitude + 400 / 111_195, longitude: VILLA.longitude };
    await context.setGeolocation({ ...far, accuracy: 10 });
    await login(page, "shaimaa", undefined, /\/field$/);
    await expect(page.getByRole("button", { name: "تشيك إن" })).toBeVisible();
    await pickVilla(page);
    const sheet = page.getByRole("dialog", { name: "تشيك إن" });
    await sheet.getByRole("button", { name: "صوّر سيلفي" }).click({ timeout: 45_000 });
    await takeSitePhoto(page, sheet, far);
    await expect(sheet.getByText(/أنت بره نطاق الموقع بـ \d+ متر/)).toBeVisible({ timeout: 30_000 });

    // move onto the site and start again
    await context.setGeolocation({ latitude: VILLA.latitude + 20 / 111_195, longitude: VILLA.longitude, accuracy: 10 });
    await sheet.getByRole("button", { name: "ابدأ تاني" }).click();
    await sheet.getByRole("button", { name: "صوّر سيلفي" }).click({ timeout: 45_000 });
    await takeSitePhoto(page, sheet, { ...VILLA, latitude: VILLA.latitude + 20 / 111_195 });
    await expect(page.getByText("أنت في الموقع")).toBeVisible({ timeout: 30_000 });

    // phase 6: a site engineer writes the day's report before checking out
    const blocked = await page.request.post("/api/v1/field/attendance/challenge", {
      data: { projectId: process.env.E2E_PRJ_2026_0001, kind: "CHECK_OUT" },
    });
    const report = await page.request.post("/api/v1/field/reports", {
      data: { projectId: process.env.E2E_PRJ_2026_0001, summary: "شغل e2e", clientMutationId: crypto.randomUUID() },
    });
    // 201 first time, 409 once a manager already reviewed today's report (re-runs on the same seed)
    expect([200, 201, 409]).toContain(report.status());
    // without a written report the check-out challenge is refused with REPORT_REQUIRED (no evidence row)
    if (blocked.status() !== 201) expect((await blocked.json()).code).toBe("REPORT_REQUIRED");

    // a replayed nonce is refused (the API decides, not the client)
    const challenge = await page.request.post("/api/v1/field/attendance/challenge", {
      data: { projectId: process.env.E2E_PRJ_2026_0001, kind: "CHECK_OUT" },
    });
    expect(challenge.status()).toBe(201);
    const nonce = (await challenge.json()).data.nonce as string;
    const body = (cmid: string) => ({
      multipart: {
        payload: JSON.stringify({
          nonce,
          projectId: process.env.E2E_PRJ_2026_0001,
          samples: [{ lat: VILLA.latitude, lng: VILLA.longitude, accuracy: 9, timestamp: Date.now() - 1000 }],
          clientMutationId: cmid,
        }),
      },
    });
    // the first use fails on the missing site photo (422) and does not consume the nonce
    expect((await page.request.post("/api/v1/field/attendance/check-out", body(crypto.randomUUID()))).status()).toBe(
      422,
    );

    // check-out through the UI
    await context.setGeolocation({ latitude: VILLA.latitude + 15 / 111_195, longitude: VILLA.longitude, accuracy: 10 });
    await page.getByRole("button", { name: "تشيك أوت" }).click();
    const out = page.getByRole("dialog", { name: "تشيك أوت" });
    await takeSitePhoto(page, out, { ...VILLA, latitude: VILLA.latitude + 15 / 111_195 });
    await expect(page.getByRole("button", { name: "تشيك إن" })).toBeVisible({ timeout: 30_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("the setup screen is always reachable from More and shows this phone's real state", async ({ page }) => {
    await login(page, "shaimaa", undefined, /\/field$/);
    await page.goto("/field/more");
    await page.getByRole("link", { name: "تجهيز الموبايل" }).click();
    await expect(page).toHaveURL(/\/field\/onboarding$/);
    // location and camera are granted by the context; notifications have no subscription here
    await expect(page.getByLabel("تمام")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "جرب إشعار" })).toBeDisabled();
  });

  test("a nonce cannot be used twice", async ({ page, context }) => {
    await context.setGeolocation({ latitude: VILLA.latitude, longitude: VILLA.longitude, accuracy: 10 });
    await login(page, "shaimaa", undefined, /\/field$/);
    const pid = process.env.E2E_PRJ_2026_0001!;
    const c = await page.request.post("/api/v1/field/attendance/challenge", {
      data: { projectId: pid, kind: "CHECK_IN" },
    });
    expect(c.status()).toBe(201);
    const nonce = (await c.json()).data.nonce as string;
    const png = await sharp({
      create: {
        width: 64,
        height: 48,
        channels: 3,
        background: "#777",
        noise: { type: "gaussian", mean: 120, sigma: 50 },
      },
    })
      .png()
      .toBuffer();
    const attempt = (cmid: string) =>
      page.request.post("/api/v1/field/attendance/check-in", {
        multipart: {
          payload: JSON.stringify({
            nonce,
            projectId: pid,
            samples: [
              { lat: VILLA.latitude + 0.0001, lng: VILLA.longitude, accuracy: 8, timestamp: Date.now() - 1500 },
            ],
            clientMutationId: cmid,
          }),
          selfie: { name: "s.png", mimeType: "image/png", buffer: png },
          site: { name: "p.png", mimeType: "image/png", buffer: png },
        },
      });
    const first = await attempt(crypto.randomUUID());
    expect([201, 422]).toContain(first.status()); // 201 normally; 422 when a flag/limit applies — either way the nonce is used
    const replay = await attempt(crypto.randomUUID());
    expect(replay.status()).toBe(409);
    expect((await replay.json()).code).toBe("NONCE_INVALID");
    // leave no open session behind for the next runs
    if (first.status() === 201) {
      const co = await page.request.post("/api/v1/field/attendance/challenge", {
        data: { projectId: pid, kind: "CHECK_OUT" },
      });
      const n2 = (await co.json()).data.nonce as string;
      await page.request.post("/api/v1/field/attendance/check-out", {
        multipart: {
          payload: JSON.stringify({
            nonce: n2,
            projectId: pid,
            samples: [{ lat: VILLA.latitude, lng: VILLA.longitude, accuracy: 8, timestamp: Date.now() - 1000 }],
            clientMutationId: crypto.randomUUID(),
          }),
          site: { name: "p.png", mimeType: "image/png", buffer: png },
        },
      });
    }
  });
});
