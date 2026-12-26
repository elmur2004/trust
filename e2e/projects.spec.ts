import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Phase 4 demo (docs/demos/phase-4.md): projects, the site store, change orders and over-plan approvals. */
test.describe("projects and site stores", () => {
  test("villa workspace: overview with milestones, store with plan bars, approved change order", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/projects");
    await expect(page.getByRole("link", { name: "PRJ-2026-0001" })).toBeVisible();
    await page.getByRole("link", { name: "PRJ-2026-0001" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "فيلا الشروق — تشطيب كامل" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "الدفعات" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "موقع المشروع على الخريطة" })).toBeVisible();

    await page.getByRole("navigation", { name: "أقسام المشروع" }).getByRole("link", { name: "المخزن" }).click();
    await expect(page).toHaveURL(/\/store$/);
    await expect(page.getByRole("meter").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "سجل الحركات" })).toBeVisible();
    await page.getByRole("button", { name: "زيادة عن المقايسة" }).click();
    await expect(page).toHaveURL(/filter=over/);

    await page
      .getByRole("navigation", { name: "أقسام المشروع" })
      .getByRole("link", { name: "المقايسة والتعديلات" })
      .click();
    await expect(page.getByRole("link", { name: "PRJ-2026-0001-CO-01" })).toBeVisible();
    await expect(page.getByText("العميل وافق").first()).toBeVisible();
  });

  test("manual project: geofence + site engineer, then start it", async ({ page }) => {
    const name = `موقع تجربة ${Date.now() % 100000}`;
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/projects");
    await page.getByRole("button", { name: "مشروع جديد" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText("مشروع يدوي").click();
    await dlg.getByLabel("العميل").selectOption({ index: 1 });
    await dlg.getByLabel("اسم المشروع").fill(name);
    await dlg.getByRole("button", { name: "إنشاء المشروع" }).click();
    await expect(page).toHaveURL(/\/projects\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.getByText("لسه هيبدأ").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "تشغيل المشروع" })).toBeDisabled();

    await page.getByRole("button", { name: "تعديل البيانات" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("خط العرض").fill("30.0512340");
    await sheet.getByLabel("خط الطول").fill("31.4123450");
    await sheet.getByRole("button", { name: "حفظ" }).click();
    await expect(page.getByText("30.0512340, 31.4123450", { exact: false })).toBeVisible();

    await page.getByRole("navigation", { name: "أقسام المشروع" }).getByRole("link", { name: "الفريق" }).click();
    await page.getByRole("button", { name: "إضافة للفريق" }).click();
    await page.getByRole("dialog").getByLabel("الشخص").selectOption({ label: "م. شيماء علي — المهندس المنفذ" });
    await page.getByRole("dialog").getByRole("button", { name: "إضافة" }).click();
    await expect(page.getByRole("cell", { name: "م. شيماء علي", exact: true })).toBeVisible();

    await page.getByRole("navigation", { name: "أقسام المشروع" }).getByRole("link", { name: "نظرة عامة" }).click();
    await page.getByRole("button", { name: "تشغيل المشروع" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "تشغيل المشروع" }).click();
    await expect(page.getByText("شغال").first()).toBeVisible();
  });

  test("change order: free line, send to the client, record approval", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/projects");
    await page.getByRole("link", { name: "PRJ-2026-0001" }).click();
    await page
      .getByRole("navigation", { name: "أقسام المشروع" })
      .getByRole("link", { name: "المقايسة والتعديلات" })
      .click();
    await page.getByRole("button", { name: "أمر تغيير جديد" }).click();
    await page.getByRole("dialog").getByLabel("العنوان").fill("بند زيادة تجربة");
    await page.getByRole("dialog").getByRole("button", { name: "إضافة" }).click();
    await expect(page).toHaveURL(/\/change-orders\/[^/]+$/);
    await page.getByRole("button", { name: "إضافة بند" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("مصدر البند").selectOption({ label: "بند حر" });
    await d.getByLabel("الوصف").fill("نقل مخلفات إضافي");
    await d.getByLabel("الوحدة", { exact: true }).fill("lumpsum");
    await d.getByLabel("الكمية (+ زيادة / − ناقص)").fill("1");
    await d.getByLabel("سعر الوحدة").fill("2500");
    await d.getByRole("button", { name: "إضافة" }).click();
    await expect(page.getByRole("cell", { name: "نقل مخلفات إضافي", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "ابعت للعميل" }).click();
    await expect(page.getByText("مستني رد العميل").first()).toBeVisible();
    await page.getByRole("button", { name: "تسجيل رد العميل" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "سجّل الموافقة" }).click();
    await expect(page.getByText("العميل وافق").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "إضافة بند" })).toHaveCount(0);
  });

  test("over-plan receipt waits in the inbox; the manager approves it", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/projects");
    await page.getByRole("link", { name: "PRJ-2026-0001" }).click();
    await page.getByRole("navigation", { name: "أقسام المشروع" }).getByRole("link", { name: "المخزن" }).click();
    await page.getByRole("button", { name: "تسجيل حركة" }).click();
    const sheet = page.getByRole("dialog", { name: "تسجيل حركة مخزن" });
    await sheet.getByRole("list", { name: "خامات المقايسة" }).getByRole("button").first().click();
    await sheet.getByLabel("الكمية").fill("888888");
    await sheet.getByLabel("المورد").selectOption({ index: 1 });
    await sheet.getByLabel("مفيش صورة؟ اكتب السبب").fill("الإذن مع المورد");
    await sheet.getByRole("button", { name: "تسجيل حركة" }).click();
    await expect(sheet.getByText(/هتزيد عن المقايسة/)).toBeVisible();
    await sheet.getByLabel("سبب الزيادة عن المقايسة").fill("طلب العميل كمية زيادة");
    await sheet.getByRole("button", { name: "تسجيل حركة" }).click();
    await expect(page.getByText("اتبعتت للمدير يوافق على الزيادة")).toBeVisible();

    await page.goto("/approvals");
    const cards = page.getByTestId("approval-card").filter({ hasText: "زيادة عن المقايسة" });
    await expect(cards.first()).toBeVisible();
    const before = await cards.count();
    await cards.first().getByRole("button", { name: "موافقة" }).click();
    await expect(cards).toHaveCount(before - 1);
  });

  test("storekeeper: every list on the stores page, its links stay in the field app, and a transfer form", async ({
    page,
  }) => {
    await login(page, "hassan.store", undefined, /\/field$/);
    await page.goto("/inventory");
    const tabs = page.getByRole("navigation", { name: "أقسام المخازن" });
    for (const name of ["طلبات الشراء", "التحويلات", "الزيادة عن الخطة", "المخازن"]) {
      await tabs.getByRole("link", { name }).click();
      await expect(tabs.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    }
    await expect(page.locator('main a[href^="/projects/"]')).toHaveCount(0);
    await page.getByRole("button", { name: "تحويل خامات" }).click();
    await expect(page.getByRole("dialog").getByLabel("من موقع")).toBeVisible();
  });
});
