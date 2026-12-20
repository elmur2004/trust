import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Phase 3 demo (docs/demos/phase-3.md): lead → paid visit → quotation PDF in under 3 minutes; pipeline moves. */
test.describe("crm and quotations", () => {
  test("lead → visit → quotation sent with a PDF, the client moves through the pipeline", async ({ page }) => {
    test.setTimeout(180_000);
    const started = Date.now();
    const name = `عميل تجربة ${Date.now() % 100000}`;
    const phone = `015${String(Date.now()).slice(-8)}`;
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/clients");
    await page.getByRole("button", { name: "عميل جديد" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("الاسم", { exact: true }).fill(name);
    await sheet.getByLabel("الموبايل", { exact: true }).fill(phone);
    await sheet.getByLabel("المصدر").selectOption({ label: "فيسبوك" });
    await sheet.getByRole("button", { name: "حفظ" }).click();
    await expect(page).toHaveURL(/\/clients\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

    // paid visit
    await page.getByRole("button", { name: "حدد زيارة" }).click();
    await page.getByLabel("الموعد", { exact: true }).fill("1/12/2026");
    await page.getByLabel("الموعد: الساعة").selectOption({ label: "10 ص" });
    await page.getByLabel("زيارة مدفوعة").check();
    await page.getByRole("dialog").getByRole("button", { name: "حفظ" }).click();
    await expect(page.getByText("زيارة", { exact: true }).first()).toBeVisible();
    await page.getByRole("tab", { name: /الزيارات/ }).click();
    await page.getByRole("button", { name: "اتعملت" }).click();
    await page.getByLabel("النتيجة").fill("شقة 150 م² محتاجة تشطيب");
    await page.getByRole("dialog").getByRole("button", { name: "حفظ" }).click();
    await page.getByRole("button", { name: "اعمل كوتيشن" }).click();
    await expect(page).toHaveURL(/\/quotations\/[^/]+$/);
    await expect(page.getByTestId("quotation-line")).toHaveCount(1);

    // add estimate preparation, send
    await page.getByLabel("الخدمة").selectOption({ label: "عمل مقايسة تفصيلية" });
    await page.getByRole("button", { name: "أضف" }).click();
    await expect(page.getByTestId("quotation-line")).toHaveCount(2);
    await page.getByRole("button", { name: "ابعت للعميل" }).click();
    await expect(page.getByText("اتبعت", { exact: true }).first()).toBeVisible();
    const id = page.url().split("/").pop()!;
    const r = await page.request.head(`/api/pdf/quotation/${id}`);
    expect([200, 202]).toContain(r.status());
    expect(Date.now() - started).toBeLessThan(180_000);

    // the client is now in the QUOTATION stage on the board
    await page.goto(`/clients?q=${encodeURIComponent(phone)}`);
    await expect(page.getByTestId("stage-QUOTATION").getByText(name)).toBeVisible();
  });

  test("pipeline: move a card with the menu; LOST asks for a reason", async ({ page }) => {
    // its own lead (earlier runs moved the seeded ones out of LEAD)
    const cardName = `عميل خسارة ${Date.now() % 100000}`;
    const phone = `012${String(Date.now()).slice(-8)}`;
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/clients");
    await page.getByRole("button", { name: "عميل جديد" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("الاسم", { exact: true }).fill(cardName);
    await sheet.getByLabel("الموبايل", { exact: true }).fill(phone);
    await sheet.getByRole("button", { name: "حفظ" }).click();
    await expect(page).toHaveURL(/\/clients\/[^/]+$/);
    await page.goto(`/clients?q=${encodeURIComponent(phone)}`);
    const card = page.getByTestId("stage-LEAD").locator("article").filter({ hasText: cardName });
    await card.getByRole("button", { name: /انقل إلى/ }).click();
    await page.getByRole("menuitem", { name: "انقل إلى: خسرناه" }).click();
    await expect(page.getByRole("dialog", { name: "العميل ده خسرناه" })).toBeVisible();
    await page.getByLabel("السبب").selectOption({ label: "مبيردش" });
    await page.getByRole("dialog").getByRole("button", { name: "انقله لخسرناه" }).click();
    await expect(page.getByTestId("stage-LOST").getByText(cardName)).toBeVisible();
  });

  test("accepted quotation → draft invoice → the accountant issues it", async ({ browser }) => {
    test.setTimeout(150_000);
    const page = await browser.newPage();
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/clients?view=table&q=" + encodeURIComponent("هاني"));
    await page
      .getByRole("link", { name: /هاني رمضان/ })
      .first()
      .click();
    await page.getByRole("button", { name: "كوتيشن جديد" }).click();
    await expect(page).toHaveURL(/\/quotations\/[^/]+$/);
    await page.getByLabel("الخدمة").selectOption({ label: "استشارة هندسية" });
    await page.getByRole("button", { name: "أضف" }).click();
    await expect(page.getByTestId("quotation-line")).toHaveCount(1);
    await page.getByRole("button", { name: "ابعت للعميل" }).click();
    await page.getByRole("button", { name: "سجّل رد العميل" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "سجّل الموافقة" }).click();
    await expect(page).toHaveURL(/\/finance\/invoices\/[^/]+$/);
    const invoiceUrl = page.url();

    const acc = await browser.newPage();
    await login(acc, "ahmed.acc", undefined, /\/dashboard$/);
    await acc.goto(invoiceUrl);
    await acc.getByRole("button", { name: "إصدار الفاتورة" }).click();
    await expect(acc.getByText(/الفاتورة اتصدرت برقم INV-/)).toBeVisible();
  });
});
