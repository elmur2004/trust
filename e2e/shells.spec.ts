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

  test("owner lands on the dashboard; sidebar on the right; English toggle flips to LTR", async ({ page }) => {
    await login(page, "amr", undefined, /\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("أهلًا يا");
    const nav = page.getByRole("navigation", { name: "القائمة الرئيسية" });
    await expect(nav.getByRole("link", { name: "المستخدمين" })).toBeVisible();

    const sidebar = page.locator("aside");
    const box = await sidebar.boundingBox();
    expect(box!.x).toBeGreaterThan(1440 / 2); // RTL: sidebar on the right

    await page.getByRole("button", { name: "قائمة المستخدم" }).click();
    await page.getByRole("menuitem", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    const boxLtr = await page.locator("aside").boundingBox();
    expect(boxLtr!.x).toBeLessThan(10);

    await page.getByRole("button", { name: "User menu" }).click();
    await page.getByRole("menuitem", { name: "العربية" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  });

  test("accountant sees only permitted navigation", async ({ page }) => {
    await login(page, "ahmed.acc", undefined, /\/dashboard$/);
    const nav = page.getByRole("navigation", { name: "القائمة الرئيسية" });
    await expect(nav.getByText("المالية والفواتير")).toBeVisible();
    await expect(nav.getByText("سجل العمليات")).toHaveCount(0);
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
    await login(page, "amr", undefined, /\/dashboard$/);
    for (const next of ["/.//evil.com", "//evil.com", "/%2e%2e//evil.com", "https://evil.com"]) {
      const res = await page.request.get(`/login?next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
      const location = res.headers()["location"] ?? "";
      expect(new URL(location || "/", "http://localhost:3000").host, `${next} → ${location}`).toBe("localhost:3000");
    }
  });
});
