import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Shared dialog behaviour (docs: design/DESIGN_SYSTEM.md "Overlays"): keyboard in, keyboard out, no lost place. */
test.describe("dialogs with the keyboard", () => {
  test("Escape gives the focus back to the button, menu or field that opened the dialog", async ({ page }) => {
    await login(page, "mahmoud", undefined, /\/dashboard$/);

    // a panel opened by a button
    await page.goto("/clients");
    const add = page.getByRole("button", { name: "عميل جديد" });
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(add).toBeFocused();

    // a dialog opened by a menu item: the item is gone, its menu button takes the focus
    await page
      .getByRole("link", { name: /هاني رمضان/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/clients\/[^/]+$/);
    const more = page.getByRole("main").getByRole("button", { name: "إجراءات", exact: true });
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(more).toBeFocused();
  });

  test("less motion: panels open in place", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto("/clients");
    await page.getByRole("button", { name: "عميل جديد" }).click();
    await expect(page.getByRole("dialog")).toHaveCSS("animation-name", "none");
  });

  test("a long form keeps its save button on the bottom edge, and the last field can still be reached", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await login(page, "amr", undefined, /\/dashboard$/);
    await page.goto("/hr/employees");
    await page.getByRole("button", { name: "موظف جديد" }).click();
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "حفظ" });
    await expect(save).toBeInViewport({ ratio: 1 });
    const gap = () =>
      dialog.evaluate((d) => {
        const row = d.querySelector("form > div:last-child")!.getBoundingClientRect();
        const last = d.querySelector("form > div:last-child")!.previousElementSibling!.getBoundingClientRect();
        return { edge: d.getBoundingClientRect().bottom - row.bottom, covered: last.bottom - (row.top + 12) };
      });
    expect(Math.abs((await gap()).edge)).toBeLessThanOrEqual(1); // nothing shows under the row
    await dialog.evaluate((d) => d.scrollTo(0, d.scrollHeight));
    expect((await gap()).covered).toBeLessThanOrEqual(0); // and at the end it covers nothing
    await expect(save).toBeInViewport({ ratio: 1 });
  });
});
