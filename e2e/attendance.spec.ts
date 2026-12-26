import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Phase 5 staff side: today's board, the exceptions queue (map + photo evidence), confirming one, the month sheet. */
test.describe("attendance (staff)", () => {
  test("board → exceptions → confirm the missed ping; month sheet renders", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/attendance");
    await expect(page.getByRole("heading", { level: 1, name: "الحضور والانصراف" })).toBeVisible();
    await expect(page.getByText("حالة المواقع الصبح")).toBeVisible();

    await page.getByRole("link", { name: "الاستثناءات" }).first().click();
    await expect(page).toHaveURL(/\/attendance\/exceptions/);
    const missed = page.getByTestId("exception-card").filter({ hasText: "ما أكدش مكانه" }).first();
    if (await missed.count()) {
      await missed.getByRole("button", { name: "أكده" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "تأكيد" }).click();
      await expect(page.getByText("اتسجل القرار")).toBeVisible();
    } else {
      await expect(page.getByTestId("exception-card").first()).toBeVisible();
    }

    await page.goto("/attendance/sheet");
    // the day grid, then each person's totals; a cell opens the day
    await expect(page.getByRole("table", { name: "كشف الشهر" })).toBeVisible();
    await expect(page.getByRole("table", { name: "إجمالي الشهر" })).toBeVisible();
    await expect(page.getByRole("rowheader", { name: "م. شيماء علي" })).toBeVisible();
    await page.getByRole("button", { name: /^م\. شيماء علي — 01\// }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("engineers cannot open the staff attendance pages", async ({ page }) => {
    await login(page, "shaimaa", undefined, /\/field$/);
    await page.goto("/attendance/exceptions");
    await expect(page).toHaveURL(/\/field$/);
  });
});
