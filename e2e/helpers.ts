import { expect, type Page } from "@playwright/test";

export const PASSWORD = process.env.SEED_PASSWORD ?? "Trust@2026";

/** Logs in through the real form (username or phone) and waits for the role's home. */
export async function login(page: Page, identifier: string, password = PASSWORD, expectPath?: RegExp) {
  await page.goto("/login");
  await page.getByLabel("اسم المستخدم أو رقم الموبايل").fill(identifier);
  await page.getByLabel("كلمة المرور").fill(password);
  await page.getByRole("button", { name: "دخول" }).click();
  if (expectPath) await expect(page).toHaveURL(expectPath);
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}
