import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/**
 * Phase 7 acceptance at 390 px: the engineer records a spend without a receipt (reason required) and one with a
 * receipt photo (Chromium's fake camera; the photo is its own outbox item sent first), sees both waiting for review,
 * and cancels them again (docs/modules/12 Acceptance).
 */
test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  permissions: ["camera"],
});

test.describe("field custody @390px (phase 7)", () => {
  test.setTimeout(120_000);

  test("spend without a receipt → pending → cancel; spend with a receipt photo", async ({ page }) => {
    await login(page, "shaimaa", undefined, /\/field$/);
    await page.getByRole("link", { name: "العهدة" }).click();
    await expect(page.getByRole("heading", { name: "عهدتي" })).toBeVisible();
    await expect(page.getByText("الرصيد")).toBeVisible({ timeout: 20_000 });

    // ── no receipt: refused without a reason, accepted with one
    const note = `e2e بدون فاتورة ${Date.now()}`;
    await page.getByRole("button", { name: "مصروف جديد" }).click();
    let sheet = page.getByRole("dialog", { name: "مصروف جديد" });
    await sheet.getByLabel("المبلغ").fill("75");
    await sheet.getByLabel("ملاحظة").fill(note);
    await sheet.getByRole("button", { name: "تسجيل" }).click();
    await expect(sheet.getByText("لازم صورة الفاتورة أو سبب إنها مش موجودة")).toBeVisible();
    await sheet.getByText("مفيش فاتورة", { exact: true }).click();
    await sheet.getByLabel("ليه مفيش فاتورة؟").fill("عامل يومية من غير وصل");
    await sheet.getByRole("button", { name: "تسجيل" }).click();
    await expect(sheet).toBeHidden({ timeout: 20_000 });
    const row = page.getByRole("listitem").filter({ hasText: note }).filter({ hasNotText: "قيد الإرسال" });
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row.getByText("مستني مراجعة")).toBeVisible();

    // ── a pending spend can be corrected
    await row.getByRole("button", { name: "تعديل" }).click();
    const edit = page.getByRole("dialog", { name: "تعديل المصروف" });
    await edit.getByLabel("المبلغ").fill("80");
    await edit.getByRole("button", { name: "حفظ التعديل" }).click();
    await expect(edit).toBeHidden({ timeout: 20_000 });
    await expect(row.getByText(/80/).first()).toBeVisible({ timeout: 20_000 });
    await row.getByRole("button", { name: "إلغاء المصروف" }).click();
    await row.getByRole("button", { name: "أيوه، الغيه" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: note }).getByText("اتلغى")).toBeVisible({
      timeout: 20_000,
    });

    // ── with a receipt photo
    const note2 = `e2e بفاتورة ${Date.now()}`;
    await page.getByRole("button", { name: "مصروف جديد" }).click();
    sheet = page.getByRole("dialog", { name: "مصروف جديد" });
    await sheet.getByLabel("المبلغ").fill("140");
    await sheet.getByLabel("ملاحظة").fill(note2);
    await sheet.getByRole("button", { name: "صوّر الفاتورة" }).click();
    const shutter = sheet.getByRole("button", { name: "صوّر الفاتورة" });
    await expect(shutter).toBeEnabled({ timeout: 45_000 });
    await shutter.click();
    await expect(sheet.getByRole("img", { name: "الفاتورة" })).toBeVisible({ timeout: 20_000 });
    await sheet.getByRole("button", { name: "تسجيل" }).click();
    await expect(sheet).toBeHidden({ timeout: 30_000 });
    const row2 = page.getByRole("listitem").filter({ hasText: note2 }).filter({ hasNotText: "قيد الإرسال" });
    await expect(row2).toBeVisible({ timeout: 30_000 });
    await expect(row2.getByRole("img", { name: "الفاتورة" })).toBeVisible();
    await row2.getByRole("button", { name: "إلغاء المصروف" }).click();
    await row2.getByRole("button", { name: "أيوه، الغيه" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: note2 }).getByText("اتلغى")).toBeVisible({
      timeout: 20_000,
    });
  });
});
