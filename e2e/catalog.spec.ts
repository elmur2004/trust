import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Phase 1 demo (docs/demos/phase-1.md): catalog costs, missing-price filter, BOM drawer, price + bulk update, roles. */
test.describe("catalog", () => {
  test("manager sees computed costs, the missing-price filter and the BOM", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/catalog/items");
    await page.getByRole("searchbox", { name: "ابحث باسم البند أو الكود" }).fill("طوب احمر ٢٥");
    const row = page.getByTestId("item-row-BW-25");
    await expect(row).toBeVisible();
    // 55×1.05×2.8 + 0.03×4500 + 0.06×1.1×350 + 0.02×25 = 161.7 + 135 + 23.1 + 0.5 = 320.3 ; + labour 85
    await expect(row).toContainText("405.30");

    await page.goto("/catalog/items?missing=true");
    await expect(page.getByTestId("item-row-GB-FM")).toContainText("مفيش سعر مصنعية");

    await page.goto("/catalog/items?q=BW-25");
    await page.getByTestId("item-row-BW-25").getByRole("button", { name: "مباني طوب أحمر ٢٥ سم" }).click();
    await page.getByRole("tab", { name: "مكونات البند" }).click();
    await expect(page.getByTestId("bom-row")).toHaveCount(4);
    await page.getByRole("tab", { name: "تفصيل التكلفة" }).click();
    await page.getByLabel("معاينة في منطقة").selectOption({ label: "الشروق" });
    // El Shorouk: brick 3, cement 4300, sand 380 → 173.25 + 129 + 25.08 + 0.5 = 327.83 ; labour 95
    await expect(page.getByRole("dialog")).toContainText("422.83");
  });

  test("manager adds a material, prices it, then raises it 10% in bulk", async ({ page }) => {
    const name = `خامة اختبار ${Date.now()}`;
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/catalog/materials");
    await page.getByRole("button", { name: "خامة جديدة" }).click();
    await page.getByLabel("الاسم بالعربي").fill(name);
    await page.getByLabel("الوحدة الأساسية").selectOption({ label: "كجم" });
    await page.getByRole("button", { name: "حفظ" }).click();
    await expect(page.getByText("الخامة اتحفظت")).toBeVisible();

    await page.getByRole("searchbox", { name: "ابحث باسم الخامة أو الكود" }).fill(name);
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: "سعر جديد" }).click();
    await page.getByLabel("السعر", { exact: true }).fill("100");
    await page.getByRole("dialog").getByRole("button", { name: "حفظ" }).click();
    await expect(row).toContainText("100.00");

    await row.getByRole("checkbox").check();
    await page.getByRole("button", { name: /تعديل جماعي/ }).click();
    await page.getByLabel("النسبة %").fill("10");
    await page.getByRole("button", { name: "طبّق التعديل" }).click();
    await expect(page.getByText("اتضاف سعر جديد")).toBeVisible();
    await expect(row).toContainText("110.00");
  });

  test("the cost preview keeps the region after a save, and prices are edited in the grid", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/catalog/items?q=BW-25");
    await page.getByTestId("item-row-BW-25").getByRole("button", { name: "مباني طوب أحمر ٢٥ سم" }).click();
    await page.getByRole("tab", { name: "تفصيل التكلفة" }).click();
    await page.getByLabel("معاينة في منطقة").selectOption({ label: "الشروق" });
    await expect(page.getByRole("dialog")).toContainText("422.83");
    await page.getByRole("tab", { name: "البيانات" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(page.getByText("البند اتحفظ")).toBeVisible();
    await page.getByRole("tab", { name: "تفصيل التكلفة" }).click();
    await expect(page.getByRole("dialog")).toContainText("422.83");

    const name = `خامة شبكة ${Date.now()}`;
    await page.goto("/catalog/materials");
    await page.getByRole("button", { name: "خامة جديدة" }).click();
    await page.getByLabel("الاسم بالعربي").fill(name);
    await page.getByLabel("الوحدة الأساسية").selectOption({ label: "كجم" });
    await page.getByRole("button", { name: "حفظ" }).click();
    await page.getByRole("searchbox", { name: "ابحث باسم الخامة أو الكود" }).fill(name);
    const row = page.getByRole("row").filter({ hasText: name });
    await row.getByRole("button", { name: /عدّل السعر — .* — عام/ }).click();
    await row.getByRole("textbox").fill("75");
    await row.getByRole("textbox").press("Enter");
    await expect(row).toContainText("75.00");
  });

  test("accountant can view but not edit; site engineer has no access", async ({ browser }) => {
    const acc = await browser.newPage();
    await login(acc, "ahmed.acc", undefined, /\/dashboard$/);
    await acc.goto("/catalog/items");
    await expect(acc.getByTestId("item-row-BW-25")).toBeVisible();
    await expect(acc.getByRole("button", { name: "بند جديد" })).toHaveCount(0);
    await expect(acc.getByRole("link", { name: "استيراد إكسل" })).toHaveCount(0);

    const eng = await browser.newPage();
    await login(eng, "shaimaa", undefined, /\/field$/);
    await eng.goto("/catalog/items");
    await expect(eng).not.toHaveURL(/\/catalog/);
  });
});
