import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Phase 2 demo (docs/demos/phase-2.md): template → keyboard lines → bundle → override → review → send → decision. */
test.describe("estimates", () => {
  test("manager builds an estimate from the template, gets it approved, sends it and records acceptance", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const title = `شقة اختبار ${Date.now()}`;
    await login(page, "mahmoud", undefined, /\/home$/);
    await page.goto("/estimates");
    await page.getByRole("button", { name: "مقايسة جديدة" }).click();
    await page.getByLabel("عنوان المقايسة").fill(title);
    await page.getByLabel("المنطقة").selectOption({ label: "الشروق" });
    await page.getByLabel("تبدأ من").selectOption({ label: "قالب: شقة ١٥٠ م² تشطيب كامل" });
    // sending needs a client
    await page.getByRole("dialog").getByRole("combobox", { name: "العميل", exact: true }).click();
    await page.getByRole("listbox").getByRole("option").first().click();
    await page.getByRole("button", { name: "إنشاء المقايسة" }).click();
    // its lines are measured: the rooms come first, and nobody has to use them
    await expect(page).toHaveURL(/\/estimates\/[^/]+\/v\/1\/takeoff$/);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await page.getByRole("navigation", { name: "صفحات المقايسة" }).getByRole("link", { name: "البنود" }).click();
    await expect(page).toHaveURL(/\/estimates\/[^/]+\/v\/1$/);
    await expect(page.getByTestId("estimate-section")).toHaveCount(8);

    // keyboard: search an item in the "أرضيات" section, Enter picks it, type the qty, Enter adds the line
    const floors = page.getByTestId("estimate-section").filter({ has: page.getByRole("heading", { name: "أرضيات" }) });
    const before = await floors.getByTestId("estimate-line").count();
    const search = floors.getByRole("combobox", { name: "ابحث عن بند وضيفه" });
    await search.click();
    await search.fill("سيراميك ارضيات");
    await expect(page.getByRole("option", { name: /تركيب سيراميك أرضيات/ })).toBeVisible();
    await search.press("Enter");
    const qty = floors.getByRole("textbox", { name: "الكمية", exact: true });
    await qty.fill("40");
    await qty.press("Enter");
    await expect(floors.getByTestId("estimate-line")).toHaveCount(before + 1);
    // focus returns to the item search for the next line
    await expect(search).toBeFocused();

    // a bundle suggestion appears only when the related item is missing; edit a quantity with the keyboard
    const firstQty = floors.getByTestId("estimate-line").first().getByRole("textbox");
    await firstQty.fill("135");
    await firstQty.press("Enter");
    await expect(firstQty).toHaveValue("135");

    // override a unit price with a reason
    await floors
      .getByTestId("estimate-line")
      .first()
      .getByRole("button", { name: /عدّل السعر/ })
      .click();
    await page.getByLabel("سعر الوحدة الجديد").fill("999");
    await page.getByLabel("سبب التعديل").fill("سعر متفق عليه مع العميل");
    await page.getByRole("dialog").getByRole("button", { name: "حفظ" }).click();
    await expect(floors.getByTestId("estimate-line").first()).toContainText("معدّل");
    await expect(page.getByText("هامش المكتب")).toBeVisible();

    // review → approve in the inbox → send
    await page.getByRole("button", { name: "ابعت للمراجعة" }).click();
    await expect(page.getByText("في المراجعة").first()).toBeVisible();
    const url = page.url();
    await page.goto("/approvals");
    const card = page.getByTestId("approval-card").filter({ hasText: title });
    await card.getByRole("button", { name: "موافقة" }).click();
    await expect(card).toHaveCount(0);
    await page.goto(url);
    await page.getByRole("button", { name: "إرسال للعميل" }).click();
    await page.getByRole("button", { name: "إرسال وقفل النسخة" }).click();
    await expect(page.getByText("اتبعتت للعميل").first()).toBeVisible();
    // locked: no quantity inputs anymore
    await expect(page.getByRole("combobox", { name: "ابحث عن بند وضيفه" })).toHaveCount(0);

    // the PDF route answers (202 while the worker renders, 200 when ready)
    const versionId = await page.evaluate(() =>
      document.querySelector("[data-version-id]")?.getAttribute("data-version-id"),
    );
    if (versionId) {
      const r = await page.request.head(`/api/pdf/estimate/${versionId}?variant=client-summary`);
      expect([200, 202]).toContain(r.status());
    }

    // client accepted (recorded by staff)
    await page.getByRole("button", { name: "سجّل رد العميل" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "سجّل الموافقة" }).click();
    await expect(page.getByText("العميل وافق").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "نسخة جديدة" })).toHaveCount(0);
  });

  test("accountant sees estimates without internal costs or the internal PDF", async ({ page }) => {
    await login(page, "ahmed.acc", undefined, /\/home$/);
    await page.goto("/estimates");
    await page.getByRole("link", { name: /EST-/ }).first().click();
    await expect(page.getByText("إجمالي المقايسة").first()).toBeVisible();
    await expect(page.getByText("هامش المكتب")).toHaveCount(0);
    await page.getByRole("button", { name: "أشكال تانية للملف" }).click();
    await expect(page.getByRole("menuitem", { name: "تكلفة داخلية" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: /ملخص للعميل/ })).toBeVisible();
  });
});
