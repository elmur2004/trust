import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { login } from "./helpers";

/**
 * The office's own take-off workbook makes the estimate (docs/modules/03 "Measure sheets"): its rooms and lists are
 * read when the estimate is started, the lines of a template are measured from them, a typical floor is entered once,
 * and the client's file gets the office's pictures ("Pictures").
 */
const line = (page: Page, item: string) => page.getByTestId("estimate-line").filter({ hasText: item });
const lines = (page: Page) =>
  page.getByRole("navigation", { name: "صفحات المقايسة" }).getByRole("link", { name: "البنود" }).click();

/** Walls the way the office measures them: around the room × its height, then what each opening takes away. */
const takeoffFile = async () => {
  const wb = new ExcelJS.Workbook();
  const room = (n: number, name: string, around: number, ceiling: number, doors: number) => {
    const [walls, hole] = [around * 3, Number((doors * 0.9 * 2.2).toFixed(2))];
    return [
      [n, name, "+", "حصر بياض الحوائط", around, 3, 1, walls, 0],
      [null, null, "-", "خصم باب", 0.9, 2.2, doors, 0, hole],
      [null, null, null, "الاجمالي", null, null, null, walls, hole, walls - hole, null, ceiling],
      [],
    ];
  };
  wb.addWorksheet("محارة").addRows([
    ["حصر بند المحارة"],
    [
      "م",
      "الفراغ المعماري",
      null,
      "بيان الاعمال",
      "الطول",
      "ارتفاع",
      "عدد",
      "الاضافه",
      "الخصم",
      "الاجمالي الحوائط",
      null,
      "الاسقف",
    ],
    ...room(1, "ريسبشن", 22, 30, 1),
    ...room(2, "غرفة نوم ماستر", 16, 16, 1),
    ...room(3, "حمام", 9, 5, 1),
    ...room(4, "مطبخ", 13, 10, 1),
  ]);
  wb.addWorksheet("بيت نور").addRows([
    ["المكان", "الطول"],
    ["ريسبشن", 12.5],
    ["غرفة نوم ماستر", 7.5],
    ["الاجمالي", 20],
  ]);
  return {
    name: "حصر تجريبي.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
  };
};

const start = async (page: Page, title: string, file?: Awaited<ReturnType<typeof takeoffFile>>) => {
  await page.goto("/estimates?new=1");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("عنوان المقايسة").fill(title);
  await dialog.getByLabel("المنطقة").selectOption({ label: "الشروق" });
  const from = dialog.getByLabel("تبدأ من");
  if (file) {
    await expect(from).toHaveValue("blank");
    await dialog.getByLabel("ملف الحصر").setInputFiles(file);
    await expect(dialog.getByText("اتقرا 4 فراغات وكشف واحد")).toBeVisible();
    await expect(from).not.toHaveValue("blank"); // sizes alone have no lines: a template is picked for them
  }
  await from.selectOption({ label: "قالب: شقة ٣ غرف — الكميات من المقاسات" });
  await dialog.getByRole("button", { name: "إنشاء المقايسة" }).click();
  await expect(page).toHaveURL(/\/estimates\/[^/]+\/v\/1\/takeoff$/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
};

test.describe("take-off", () => {
  test.setTimeout(120_000);

  test("an estimate out of the office's take-off workbook, with a sheet, a sum and a typical floor", async ({
    page,
  }) => {
    await login(page, "mahmoud", undefined, /\/home$/);
    await start(page, `مقايسة من حصر ${Date.now()}`, await takeoffFile());

    // the file's rooms take the place of the template's, each with its own door
    await expect(page.getByTestId("takeoff-report")).toBeVisible();
    await expect(page.getByTestId("room-row")).toHaveCount(4);
    await expect(page.getByTestId("room-row").first()).toContainText("باب 0.9 × 2.2");
    await expect(page.getByTestId("takeoff-sums")).toContainText("61"); // the ceilings
    await expect(page.getByTestId("takeoff-sums")).toContainText("172.08"); // 60 × 3 − 4 doors
    await expect(page.getByTestId("sheet")).toHaveCount(1);
    await expect(page.getByTestId("sheet-total")).toContainText("20");

    // a floor belongs in one line: out of its line it is in none, and in a second line it is paid twice
    const rules = page.getByRole("region", { name: "ربط البنود بالحصر" });
    const rule = (item: string) => rules.getByTestId("rule-row").filter({ hasText: item });
    const kitchenOf = async (item: string, on: boolean) => {
      const rooms = rule(item).locator("details");
      if ((await rooms.getAttribute("open")) === null) await rooms.locator("summary").click();
      await rooms.getByRole("checkbox", { name: "مطبخ" }).first().setChecked(on);
    };
    const twice = "الأرضية بتتحسب مرتين، هنا وفي بند تاني: مطبخ";
    await kitchenOf("تركيب سيراميك أرضيات", false);
    await expect(rules.getByRole("status")).toHaveText("أرضيات مش محسوبة في أي بند: مطبخ");
    await kitchenOf("تركيب بورسلين أرضيات", true);
    await expect(rules.getByRole("status")).toBeEmpty();
    await kitchenOf("تركيب سيراميك أرضيات", true);
    await expect(rules.getByText(twice)).toHaveCount(2);
    await rules.getByRole("button", { name: /محتاج مراجعة/ }).click();
    await expect(rule("بياض محارة داخلي")).toHaveCount(0);
    await kitchenOf("تركيب بورسلين أرضيات", false);
    await expect(rules.getByText(twice)).toHaveCount(0);
    await expect(rule("تركيب بورسلين أرضيات")).toBeVisible(); // put right, it does not leave from under the hand
    await rules.getByRole("button", { name: /^الكل/ }).click();
    await expect(rule("بياض محارة داخلي")).toBeVisible();

    // a row of the list may be typed as a sum
    await page
      .getByTestId("sheet")
      .getByRole("button", { name: /بيت نور/ })
      .click();
    await page.getByRole("button", { name: "إضافة صف" }).click();
    await expect(page.getByTestId("sheet-row")).toHaveCount(3);
    const added = page.getByTestId("sheet-row").last();
    await added.getByRole("textbox", { name: /^البيان/ }).fill("طرقة");
    await added.getByRole("textbox", { name: /^الطول/ }).fill("3.6+1.4");
    await expect(page.getByTestId("sheet-total")).toContainText("25");
    await added.getByRole("textbox", { name: /^الطول/ }).press("Tab");
    await expect(added.getByRole("textbox", { name: /^الطول/ })).toHaveValue("5");

    // leaving before saving loses nothing
    await page.getByRole("link", { name: "كل الأيقونات" }).click();
    await expect(page).toHaveURL(/\/home$/);
    await page.goBack();
    await expect(page.getByText("رجّعنا تعديلاتك اللي ما كانتش اتحفظت")).toBeVisible();
    await expect(page.getByTestId("sheet-total")).toContainText("25");
    await page.getByRole("button", { name: "احفظ واحسب الكميات" }).click();
    await expect(page.getByText(/اتغيرت كمي/)).toBeVisible();

    await lines(page);
    await expect(line(page, "بياض محارة داخلي").getByRole("textbox")).toHaveValue("233.08"); // walls + ceilings
    await expect(line(page, "بيت نور").getByRole("textbox")).toHaveValue("25");

    // the same floor four times over: named once, repeated once
    await page.getByRole("navigation", { name: "صفحات المقايسة" }).getByRole("link", { name: "الحصر" }).click();
    for (const [i, room] of ["ريسبشن", "غرفة نوم ماستر", "حمام", "مطبخ"].entries()) {
      await page
        .getByTestId("room-row")
        .nth(i)
        .getByRole("button", { name: /تفاصيل أكتر/ })
        .click();
      await page.getByLabel(`الدور — ${room}`).fill("المتكرر");
      await page.getByLabel(`الدور — ${room}`).press("Tab");
    }
    await expect(page.getByTestId("floor")).toHaveCount(1);
    await page.getByLabel("الدور متكرر كام مرة — المتكرر").fill("4");
    await expect(page.getByTestId("takeoff-sums")).toContainText("688.32"); // 172.08 × 4
    // a better name for the floor: its rooms and its number go along
    await page.getByRole("button", { name: "غيّر اسم الدور — المتكرر" }).click();
    await page.getByLabel("اسم الدور — المتكرر").fill("الأدوار من 1 لـ 4");
    await page.getByLabel("اسم الدور — المتكرر").press("Enter");
    await expect(page.getByLabel("الدور متكرر كام مرة — الأدوار من 1 لـ 4")).toHaveValue("4");
    await expect(page.getByRole("button", { name: "غيّر اسم الدور — الأدوار من 1 لـ 4" })).toBeFocused();
    await expect(page.getByTestId("takeoff-sums")).toContainText("688.32");
    await page.getByRole("button", { name: "احفظ واحسب الكميات" }).click();
    await expect(page.getByText(/اتغيرت كمي/)).toBeVisible();
    await lines(page);
    await expect(line(page, "بياض محارة داخلي").getByRole("textbox")).toHaveValue("932.32");
    // a list is what it is: the floors don't multiply it
    await expect(line(page, "بيت نور").getByRole("textbox")).toHaveValue("25");
  });

  test("a cover and a section's pictures go in the client's file, and out again", async ({ page }) => {
    const picture = async (name: string, colour: string) => ({
      name,
      mimeType: "image/png",
      buffer: await page
        .evaluate(async (fill) => {
          const c = document.createElement("canvas");
          [c.width, c.height] = [1200, 800];
          const g = c.getContext("2d")!;
          g.fillStyle = fill;
          g.fillRect(0, 0, 1200, 800);
          const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/png"));
          return [...new Uint8Array(await blob.arrayBuffer())];
        }, colour)
        .then((bytes) => Buffer.from(bytes)),
    });
    await login(page, "mahmoud", undefined, /\/home$/);
    await start(page, `مقايسة بصور ${Date.now()}`);
    await lines(page);
    await expect(page.getByTestId("estimate-section").first()).toBeVisible();

    await page.getByRole("button", { name: "صورة الغلاف" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=file]").setInputFiles(await picture("cover.png", "#b98a4a"));
    await expect(dialog.getByRole("button", { name: "غيّر صورة الغلاف" })).toBeVisible();
    await expect(dialog.getByRole("img")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    const section = page.getByTestId("estimate-section").first();
    const name = (await section.getByRole("heading", { level: 2 }).textContent())!;
    await section.getByRole("button", { name: `إجراءات — ${name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "صور القسم" }).click();
    await dialog
      .locator("input[type=file]")
      .setInputFiles([await picture("a.png", "#6e675e"), await picture("b.png", "#d9c9a8")]);
    await expect(dialog.getByTestId("photo")).toHaveCount(2);
    await dialog.getByLabel("الكلام تحت الصورة").first().fill("نموذج من شغلنا");
    await dialog.getByRole("button", { name: "حفظ" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(section.getByTestId("section-photos").getByRole("img")).toHaveCount(2);

    // the draft file is made with them
    const id = await page.locator("[data-version-id]").getAttribute("data-version-id");
    await expect
      .poll(async () => (await page.request.head(`/api/pdf/estimate/${id}?variant=client-detailed`)).status(), {
        timeout: 60_000,
      })
      .toBe(200);

    // one goes; the other keeps its caption after a reload
    await section.getByTestId("section-photos").getByRole("button").first().click();
    const sure = page.getByTestId("confirm-dialog");
    await dialog.getByTestId("photo").last().getByRole("button", { name: /شيل/ }).click();
    await sure.getByRole("button", { name: "شيل" }).click();
    await expect(dialog.getByTestId("photo")).toHaveCount(1);
    await page.reload();
    await expect(section.getByTestId("section-photos").getByRole("img")).toHaveCount(1);
    await expect(section.getByRole("img", { name: "نموذج من شغلنا" })).toBeVisible();

    // the pictures were put in for one client: giving the estimate to another asks first
    const give = async (n: number) => {
      await page.getByRole("button", { name: "تعديل البيانات" }).click();
      await dialog.getByRole("combobox", { name: "العميل", exact: true }).click();
      await page.getByRole("listbox").getByRole("option").nth(n).click();
      await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
    };
    await give(0);
    await expect(dialog).toHaveCount(0);
    await give(1);
    await sure.getByRole("button", { name: "رجوع" }).click();
    await expect(dialog).toContainText("أكّد إنها للعميل الجديد");
    await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
    await sure.getByRole("button", { name: "غيّر العميل" }).click();
    await expect(dialog).toHaveCount(0);

    // a copy offers this client's title, and not to somebody else
    await page.goto(`/estimates?new=1&copy=${id}`);
    const title = dialog.getByLabel("عنوان المقايسة");
    await expect(title).toHaveValue(/^نسخة من مقايسة بصور/);
    await dialog.getByRole("combobox", { name: "العميل", exact: true }).click();
    await page.getByRole("listbox").getByRole("option").nth(2).click();
    await expect(title).toHaveValue("");
  });
});
