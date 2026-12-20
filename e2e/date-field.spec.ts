import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Dates read day first everywhere, whatever language the browser is set to (`ui/date-input.tsx`). */
test.use({ locale: "en-US" });

test.describe("date field", () => {
  test("typed day first, a wrong date cannot be saved, the calendar works with the keyboard", async ({ page }) => {
    await login(page, "amr", undefined, /\/dashboard$/);
    await page.goto("/settings/calendar");
    const date = page.locator("#hol-date");
    const add = page.getByRole("button", { name: "إضافة", exact: true });

    // a date that does not exist: the field says how to write it, and the form is not sent
    await date.fill("31/2/2027");
    await page.getByLabel("اسم الإجازة").fill("تجربة خانة التاريخ");
    await expect(page.getByText("اكتب التاريخ باليوم وبعده الشهر والسنة", { exact: false })).toBeVisible();
    await add.click();
    await expect(page.getByText("تجربة خانة التاريخ")).toHaveCount(0);

    // Arabic digits and a missing zero are fine; 5/3 is the fifth of March
    await date.fill("٥/٣/٢٠٢٧");
    await date.blur();
    await expect(date).toHaveValue("05/03/2027");

    // a short year counts once the field is left or Enter is pressed, also the second time: the new date is sent
    await date.fill("6/3/27");
    await date.blur();
    await expect(date).toHaveValue("06/03/2027");
    await date.fill("5/3/27");
    await date.press("Enter");
    const row = page.getByRole("listitem").filter({ hasText: "تجربة خانة التاريخ" });
    await expect(row).toContainText("05/03/2027");
    await row.getByRole("button").click();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "شيل" }).click();
    await expect(page.getByTestId("confirm-dialog")).toBeHidden();
    await expect(row).toHaveCount(0);
    await expect(page.locator("main section:focus")).toBeVisible(); // the row is gone, the keyboard stays in its card
    await date.fill("5/3/2027");

    // the calendar opens on that day; in Arabic the left arrow goes forward
    await page.locator("#hol-date ~ button").press("Enter");
    const calendar = page.getByRole("dialog", { name: "اختار التاريخ" });
    await expect(calendar.getByRole("button", { name: /\D5 مارس 2027/ })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(calendar.getByRole("button", { name: /\D6 مارس 2027/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("PageDown");
    await expect(calendar.getByRole("button", { name: /13 أبريل 2027/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(calendar).toBeHidden();
    await expect(date).toHaveValue("13/04/2027");
    await expect(page.locator("#hol-date ~ button")).toBeFocused();
  });

  test("the day of the tasks page is typed or picked, and the address follows it", async ({ page }) => {
    await login(page, "amr", undefined, /\/dashboard$/);
    await page.goto("/tasks?date=2026-12-20");
    const day = page.getByRole("main").getByRole("textbox", { name: "اليوم" });
    await expect(day).toHaveValue("20/12/2026");
    await expect(page.getByText("الأحد", { exact: true })).toBeVisible();
    await day.fill("7/1/2027");
    await expect(page).toHaveURL(/date=2027-01-07/);
    await day.blur();
    await expect(day).toHaveValue("07/01/2027");
    await expect(page.getByText("الخميس", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "التالي" }).click();
    await expect(day).toHaveValue("08/01/2027");
  });

  test("on a phone the whole calendar is on screen, over the form it belongs to", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await login(page, "amr", undefined, /\/dashboard$/);
    await page.goto("/clients");
    await page.locator("main").getByRole("link", { name: "كريم سامي" }).first().click();
    await page.getByRole("button", { name: "حدد زيارة" }).click();
    const form = page.getByRole("dialog", { name: "حدد زيارة" });
    const calendar = page.getByRole("dialog", { name: "اختار التاريخ" });

    // outside the calendar closes the calendar only, not the form under it
    await form.getByRole("button", { name: "افتح التقويم" }).click();
    await expect(calendar.getByRole("button", { name: "الشهر اللي فات" })).toBeInViewport({ ratio: 1 });
    await expect(calendar.getByRole("button", { name: "النهارده" })).toBeInViewport({ ratio: 1 });
    await page.mouse.click(180, 20);
    await expect(calendar).toBeHidden();
    await expect(form).toBeVisible();

    await form.getByRole("button", { name: "افتح التقويم" }).click();
    await calendar.getByRole("button", { name: "الشهر الجاي" }).click();
    const day = calendar.getByRole("gridcell").getByRole("button").nth(14);
    const name = (await day.getAttribute("aria-label"))!;
    await day.click();
    await expect(calendar).toBeHidden();
    await expect(form.getByRole("textbox", { name: "الموعد" })).toHaveValue(/^15\/\d\d\/\d{4}$/);
    expect(name).toContain("15");
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
  });
});
