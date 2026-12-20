import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.describe("field PWA @390px", () => {
  test("engineer signs in by phone, sees only their site, and stays in the field shell", async ({ page }) => {
    await login(page, "01012345678", undefined, /\/field$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    // the check-in card names the site too once it has loaded, so look at the site's own card
    await expect(page.getByTestId("project-PRJ-2026-0001")).toContainText("فيلا الشروق — تشطيب كامل");
    await expect(page.getByText("شقة الزقازيق")).toHaveCount(0);

    const nav = page.getByRole("navigation", { name: "القائمة الرئيسية" });
    for (const tab of ["اليوم", "التاسكات", "المخزن", "العهدة", "المزيد"])
      await expect(nav.getByRole("link", { name: tab })).toBeVisible();
    const tabBox = await nav.getByRole("link", { name: "اليوم" }).boundingBox();
    expect(tabBox!.height).toBeGreaterThanOrEqual(48);

    // no horizontal scroll at 390 px
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/field$/);
  });

  test("engineer gets 403 for another site's store (acceptance)", async ({ page }) => {
    await login(page, "shaimaa", undefined, /\/field$/);
    const own = await page.request.get(`/api/v1/field/projects/${await projectId(page, "PRJ-2026-0001")}/store`);
    expect(own.status()).toBe(200);
    const other = await page.request.get(`/api/v1/field/projects/${await projectId(page, "PRJ-2026-0002")}/store`);
    expect(other.status()).toBe(403);
    expect(await other.json()).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});

test("client portal fits 390 px without horizontal scroll (rtl review blocker)", async ({ page }) => {
  await login(page, "karim.villa", undefined, /\/portal(\/\w+)?$/);
  await expect(page.getByText("فيلا الشروق — تشطيب كامل")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test.describe("field store @390px (phase 4)", () => {
  test("engineer records a receipt over plan: asked for a reason, sent for approval", async ({ page }) => {
    await login(page, "shaimaa", undefined, /\/field$/);
    await page.getByRole("navigation", { name: "القائمة الرئيسية" }).getByRole("link", { name: "المخزن" }).click();
    await expect(page).toHaveURL(/\/field\/store$/);
    await expect(page.getByRole("heading", { name: "خامات الموقع" })).toBeVisible();
    const picker = page.getByRole("group", { name: "اختار الموقع" });
    if (await picker.count()) await picker.getByRole("button", { name: "فيلا الشروق — تشطيب كامل" }).click();
    await expect(page.getByRole("meter").first()).toBeVisible();
    const receive = page.getByRole("button", { name: "استلام" });
    expect((await receive.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await receive.click();
    const sheet = page.getByRole("dialog", { name: "استلام" });
    await sheet.getByRole("list", { name: "خامات المقايسة" }).getByRole("button").first().click();
    await sheet.getByLabel("الكمية").fill("999999");
    await sheet.getByLabel("المورد").selectOption({ index: 1 });
    await sheet.getByRole("button", { name: "تسجيل حركة" }).click();
    await expect(sheet.getByText(/هتزيد عن المقايسة/)).toBeVisible();
    await sheet.getByLabel("سبب الزيادة عن المقايسة").fill("تجربة زيادة من الموقع");
    await sheet.getByRole("button", { name: "تسجيل حركة" }).click();
    await expect(page.getByText("اتبعتت للمدير يوافق على الزيادة")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

/** Seed project id by code (resolved in e2e/global-setup.ts). */
async function projectId(_page: import("@playwright/test").Page, code: string): Promise<string> {
  const id = process.env[`E2E_${code.replaceAll("-", "_")}`];
  if (!id) throw new Error(`Seed project ${code} not found`);
  return id;
}
