import { expect, type Locator, type Page } from "@playwright/test";

export const PASSWORD = process.env.SEED_PASSWORD ?? "Trust@2026";

/** Logs in through the real form (username or phone) and waits for the role's home. */
export async function login(page: Page, identifier: string, password = PASSWORD, expectPath?: RegExp) {
  // the field app opens the phone-setup screen once on a new browser; these flows start on Today
  await page.addInitScript((u) => localStorage.setItem(`trust.setupSeen.${u}`, "1"), identifier);
  await page.goto("/login");
  await page.getByLabel("اسم المستخدم أو رقم الموبايل").fill(identifier);
  await page.getByLabel("كلمة المرور").fill(password);
  await page.getByRole("button", { name: "دخول" }).click();
  if (expectPath) await expect(page).toHaveURL(expectPath);
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}

/**
 * Takes the site photo that ends a check-in or check-out. A real phone keeps sending fixes while the person takes the
 * photos; the emulated one sends one per setGeolocation, and the server refuses a fix older than 30 seconds.
 */
export async function takeSitePhoto(page: Page, sheet: Locator, at: { latitude: number; longitude: number }) {
  const shoot = sheet.getByRole("button", { name: "صوّر الموقع" });
  await expect(shoot).toBeEnabled({ timeout: 45_000 });
  await page.context().setGeolocation({ ...at, accuracy: 10 });
  await shoot.click();
}
