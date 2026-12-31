import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

/**
 * The fast estimate (docs/modules/03 "Fast estimate"): a template and the room sizes give a whole priced estimate; an
 * estimate kept in Excel comes in with its sections and prices; what the client buys lands on its lines; a revised
 * version shows its saving line by line, on screen and in Excel.
 */
const pickClient = async (page: Page, scope: ReturnType<Page["getByRole"]>) => {
  await scope.getByRole("combobox", { name: "العميل", exact: true }).click();
  await page.getByRole("listbox").getByRole("option").first().click();
};
const pasteInto = (page: Page, label: string, text: string) =>
  page.getByLabel(label, { exact: true }).evaluate((el, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", value);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, text);

test.describe("fast estimate", () => {
  test.setTimeout(120_000);

  test("a template with rooms: type this client's sizes and every quantity follows", async ({ page }) => {
    const title = `شقة سريعة ${Date.now()}`;
    await login(page, "mahmoud", undefined, /\/home$/);
    await page.goto("/estimates?new=1");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("عنوان المقايسة").fill(title);
    await dialog.getByLabel("المنطقة").selectOption({ label: "الشروق" });
    await dialog.getByLabel("تبدأ من").selectOption({ label: "قالب: شقة ٣ غرف — الكميات من المقاسات" });
    await pickClient(page, dialog);
    await dialog.getByRole("button", { name: "إنشاء المقايسة" }).click();

    // a template with rooms opens on them
    await expect(page).toHaveURL(/\/estimates\/[^/]+\/v\/1\/takeoff$/);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByTestId("room-row")).toHaveCount(8);
    await expect(page.getByText("الكميات محسوبة على الأبعاد دي")).toBeVisible();
    await expect(page.getByTestId("takeoff-sums")).toContainText("93.82");
    await page.getByLabel("الطول (م) — ريسبشن").fill("٨"); // Arabic digits are fine
    await expect(page.getByTestId("takeoff-sums")).toContainText("101.92"); // 1.8 m × 4.5 more floor
    await expect(page.getByText(/هتتغيّر/)).toBeVisible();
    // leaving before saving loses nothing: the typed size is there on the way back
    await page.getByRole("link", { name: "كل الأيقونات" }).click();
    await expect(page).toHaveURL(/\/home$/);
    await page.goBack();
    await expect(page.getByText("رجّعنا تعديلاتك اللي ما كانتش اتحفظت")).toBeVisible();
    await expect(page.getByTestId("takeoff-sums")).toContainText("101.92");
    await page.getByRole("button", { name: "احفظ واحسب الكميات" }).click();
    await expect(page.getByText(/اتغيرت كمي/)).toBeVisible();

    // the lines: porcelain = 8 × 4.5 + the bedrooms and the corridor
    await page.getByRole("navigation", { name: "صفحات المقايسة" }).getByRole("link", { name: "البنود" }).click();
    const porcelain = page.getByTestId("estimate-line").filter({ hasText: "تركيب بورسلين أرضيات" });
    await expect(porcelain.getByRole("textbox")).toHaveValue("81");
    await expect(porcelain.getByText("من الحصر")).toBeVisible();
    // a quantity typed over it stays the person's own
    await porcelain.getByRole("textbox").fill("85");
    await porcelain.getByRole("textbox").press("Enter");
    await expect(porcelain.getByText("من الحصر")).toHaveCount(0);
    await page.reload();
    await expect(porcelain.getByRole("textbox")).toHaveValue("85");

    await page.getByRole("button", { name: "ابعت للمراجعة" }).click();
    await expect(page.getByText("في المراجعة").first()).toBeVisible();
  });

  test("an Excel estimate comes in priced, links to the rooms, and takes the client's own purchases", async ({
    page,
  }) => {
    const stamp = Date.now();
    const title = `مقايسة من ملف ${stamp}`;
    const sheet = [
      ["م", "البند", "الوحدة", "الكمية", "الفئة", "الإجمالي", "ملاحظات"],
      ["1 — أعمال البياض"],
      ["1.1", `بياض داخلي للحوائط والأسقف ${stamp}`, "م²", "271", "240", "65040", "بخصم الفتحات"],
      ["2 — أعمال الأرضيات"],
      ["2.1", `أرضيات بورسلين ${stamp}`, "م²", "62.94", "250", "15735", ""],
      ["2.2", `نظافة ${stamp}`, "مقطوعية", "1", "2000", "2000", ""],
      ["2.3", `نظافة ${stamp}`, "مقطوعية", "1", "2000", "2050", ""], // copied and forgotten, its total typed over
      ["", "إجمالي البنود", "", "", "", "82775", ""],
    ];
    await login(page, "mahmoud", undefined, /\/home$/);
    await page.goto("/estimates/import");
    await page.getByLabel("ملف المقايسة").setInputFiles({
      name: `${title}.csv`,
      mimeType: "text/csv",
      buffer: Buffer.from("﻿" + sheet.map((r) => r.join(",")).join("\r\n"), "utf8"),
    });
    await page.getByRole("button", { name: "اقرا الملف" }).click();
    await expect(page.getByTestId("import-found")).toContainText("4 بنود في قسمين");
    await expect(page.getByText("4 بنود مش في الكتالوج")).toBeVisible();
    // the copy is marked, stands alone among the lines to check, and stays behind
    const reviewing = page.getByRole("checkbox", { name: "اعرض اللي محتاج مراجعة بس (1)" });
    await reviewing.check();
    const copy = page.getByRole("checkbox", { name: `نظافة ${stamp}` });
    await expect(copy).toHaveCount(1);
    await expect(page.getByText("إجماليه في الملف 2,050.00")).toBeVisible();
    await copy.uncheck();
    await expect(page.getByTestId("import-sum")).toContainText("82,775.00");
    await expect(page.getByTestId("import-sum")).toContainText("بند واحد مش هيتنقل");
    await reviewing.uncheck();
    await expect(copy).toHaveCount(2);
    await page.getByText(/صف واحد مش هيتنقل/).click();
    await expect(page.getByText("إجمالي أو إشراف: بيتحسب لوحده")).toBeVisible();

    await page.getByRole("radio", { name: "مقايسة لعميل" }).check();
    await page.getByLabel("عنوان المقايسة").fill(title);
    await page.getByLabel("المنطقة").selectOption({ label: "الشروق" });
    await pickClient(page, page.getByRole("main"));
    await page.getByRole("button", { name: "سجّل المقايسة" }).click();
    await expect(page).toHaveURL(/\/takeoff$/);
    const base = page.url().replace(/\/takeoff$/, "");

    // rooms pasted from a sheet: two rows, the kind read from the name
    // the page starts with one empty room to type or paste into
    await pasteInto(page, "الفراغ", "ريسبشن\t6\t4\t3\t1\t0\nغرفة نوم\t4\t3\t3\t1\t0");
    await expect(page.getByTestId("room-row")).toHaveCount(2);
    await expect(page.getByLabel("النوع — غرفة نوم")).toHaveValue("BEDROOM");
    await page.getByRole("button", { name: "احفظ واحسب الكميات" }).click();
    await expect(page.getByText(/اتغيرت كمي/)).toBeVisible();
    await page.goto(base);
    await expect(page.getByTestId("estimate-line")).toHaveCount(3);
    const tiles = page.getByTestId("estimate-line").filter({ hasText: `أرضيات بورسلين ${stamp}` });
    await expect(tiles.getByRole("textbox")).toHaveValue("36"); // 24 + 12
    await expect(tiles).toContainText("9,000.00"); // at the sheet's 250

    // a porcelain bill the client paid: its value lands on the line it is for
    await page.goto(`${base}/purchases`);
    await page.getByRole("button", { name: "سجّل ورقة" }).first().click();
    const paper = page.getByRole("dialog");
    await paper.getByLabel("المورد", { exact: true }).fill("معرض النيل للبورسلين");
    await paper.getByLabel("الصنف 1", { exact: true }).fill("بورسلين 60×120");
    await paper.getByLabel("الكمية — بورسلين 60×120").fill("40");
    await paper.getByLabel("السعر — بورسلين 60×120").fill("500");
    await paper.getByLabel("على بند — بورسلين 60×120").selectOption({ label: `أرضيات بورسلين ${stamp}` });
    await paper.getByRole("button", { name: "حفظ" }).click();
    await expect(page.getByText("الورقة اتسجلت")).toBeVisible();
    await expect(page.getByText("معرض النيل للبورسلين").first()).toBeVisible();
    await page.goto(base);
    await expect(tiles).toContainText("20,000.00");

    // the same estimate back in Excel, for the client and for the office
    const id = await page.locator("[data-version-id]").getAttribute("data-version-id");
    for (const layout of ["client", "internal"]) {
      const file = await page.request.get(`/api/estimates/${id}/xlsx?layout=${layout}`);
      expect(file.status(), layout).toBe(200);
      expect(file.headers()["content-type"]).toContain("spreadsheetml");
    }
  });

  test("a revised version shows its saving; the accountant gets no office Excel", async ({ page }) => {
    await login(page, "ahmed.acc", undefined, /\/home$/);
    await page.goto("/estimates");
    await page
      .getByRole("link", { name: /شقة الزقازيق/ })
      .first()
      .click();
    await page.getByRole("link", { name: "مقارنة النسخ" }).click();
    await expect(page.getByText("إجمالي الوفر")).toBeVisible();
    await expect(page.getByText("5,000.00").first()).toBeVisible(); // the discount of v2
    await page.getByRole("link", { name: "البنود", exact: true }).click();
    const id = await page.locator("[data-version-id]").getAttribute("data-version-id");
    expect((await page.request.get(`/api/estimates/${id}/xlsx?layout=client`)).status()).toBe(200);
    expect((await page.request.get(`/api/estimates/${id}/xlsx?layout=internal`)).status()).toBe(403);
    await page.goto("/estimates/import");
    await expect(page).toHaveURL(/\/no-access$/);
  });
});
