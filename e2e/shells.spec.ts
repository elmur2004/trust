import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.describe("staff shell", () => {
  test("anonymous users are sent to login with next, in Arabic RTL", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.getByRole("heading", { name: "تسجيل الدخول" })).toBeVisible();
  });

  test("wrong password shows an Arabic error", async ({ page }) => {
    await login(page, "amr", "wrong-password");
    await expect(page.getByRole("alert").filter({ hasText: "اسم المستخدم أو كلمة المرور غير صحيحة" })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("owner lands on the icons; an app opens its icons; the top bar leads on and back", async ({ page }) => {
    await login(page, "amr", undefined, /\/home$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("أهلا يا");
    const apps = page.locator("main").getByRole("navigation", { name: "القائمة الرئيسية" });
    await expect(apps.getByRole("link")).toHaveCount(11);
    // RTL: the first icon is on the right half
    const box = await apps.getByRole("link").first().boundingBox();
    expect(box!.x).toBeGreaterThan(1440 / 2);

    // an app with several pages opens their icons
    await apps.getByRole("link", { name: "الموارد البشرية" }).click();
    await expect(page).toHaveURL(/\/home\/hr$/);
    const icons = page.locator("main").getByRole("navigation", { name: "الموارد البشرية" });
    await expect(icons.getByRole("link", { name: "الموظفين" })).toBeVisible();
    await icons.getByRole("link", { name: "المرتبات", exact: true }).click();
    await expect(page).toHaveURL(/\/payroll$/);

    // the top bar: the app's other pages, then back to all the icons
    const bar = page.getByRole("banner").getByRole("navigation", { name: "القائمة الرئيسية" });
    await bar.getByRole("button", { name: "صفحات الموارد البشرية" }).click();
    await expect(page.getByRole("menuitem", { name: "المرتبات", exact: true })).toHaveAttribute("aria-current", "page");
    await page.getByRole("menuitem", { name: "الموظفين" }).click();
    await expect(page).toHaveURL(/\/hr\/employees$/);
    await bar.getByRole("link", { name: /كل الأيقونات/ }).click();
    await expect(page).toHaveURL(/\/home$/);

    // an app with one page opens it directly
    await apps.getByRole("link", { name: "لوحة المتابعة" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("the English toggle flips the launcher to LTR", async ({ page }) => {
    await login(page, "amr", undefined, /\/home$/);
    await page.getByRole("button", { name: "قائمة المستخدم" }).click();
    await page.getByRole("menuitem", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    const box = await page.locator("main").getByRole("link", { name: "Dashboard" }).boundingBox();
    expect(box!.x).toBeLessThan(1440 / 2);

    await page.getByRole("button", { name: "User menu" }).click();
    await page.getByRole("menuitem", { name: "العربية" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  });

  test("accountant sees only permitted icons", async ({ page }) => {
    await login(page, "ahmed.acc", undefined, /\/home$/);
    const apps = page.locator("main").getByRole("navigation", { name: "القائمة الرئيسية" });
    await apps.getByRole("link", { name: "المالية" }).click();
    await expect(page.locator("main").getByRole("link", { name: "فواتير العملاء" })).toBeVisible();
    await page.goto("/home/settings");
    await expect(page.locator("main").getByRole("link", { name: "المستخدمين" })).toBeVisible();
    await expect(page.locator("main").getByRole("link", { name: "سجل العمليات" })).toHaveCount(0);
    await page.goto("/audit");
    await expect(page).toHaveURL(/\/no-access$/);
  });
});

// a client with one project goes straight to it (/portal → /portal/<id>, phase 7)
test.describe("client portal", () => {
  test("client sees only their project and cannot open other shells", async ({ page }) => {
    await login(page, "karim.villa", undefined, /\/portal(\/\w+)?$/);
    await expect(page.getByText("فيلا الشروق — تشطيب كامل")).toBeVisible();
    await expect(page.getByText("شقة الزقازيق")).toHaveCount(0);
    await page.goto("/field");
    await expect(page).toHaveURL(/\/portal(\/\w+)?$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/portal(\/\w+)?$/);
  });

  test("client calls to the field API are refused", async ({ page }) => {
    await login(page, "karim.villa", undefined, /\/portal(\/\w+)?$/);
    const res = await page.request.get("/api/v1/field/projects/anything/store");
    expect(res.status()).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});

test.describe("redirect safety", () => {
  test("a crafted ?next= never leaves the site (authz review B-1)", async ({ page }) => {
    await login(page, "amr", undefined, /\/home$/);
    for (const next of ["/.//evil.com", "//evil.com", "/%2e%2e//evil.com", "https://evil.com"]) {
      const res = await page.request.get(`/login?next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
      const location = res.headers()["location"] ?? "";
      expect(new URL(location || "/", "http://localhost:3000").host, `${next} → ${location}`).toBe("localhost:3000");
    }
  });
});
