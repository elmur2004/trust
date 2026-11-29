import { expect, test } from "@playwright/test";
import { login, PASSWORD } from "./helpers";

/**
 * Demo steps 9–10: role change revokes sessions; a temporary password forces a change at first sign-in.
 * Uses the seed account `new.engineer` and restores it, so the test can run repeatedly.
 */
test("owner resets a password, user is forced to change it; role change logs the user out", async ({ browser }) => {
  const owner = await browser.newPage();
  await login(owner, "amr", undefined, /\/dashboard$/);
  await owner.goto("/settings/users");
  const row = owner.getByTestId("user-row-new.engineer");
  await expect(row).toBeVisible();

  // temporary password, shown once
  await row.getByRole("button", { name: /إجراءات/ }).click();
  await owner.getByRole("menuitem", { name: "كلمة مرور مؤقتة" }).click();
  const otp = (await owner.getByTestId("one-time-password").textContent())!.trim();
  expect(otp).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await owner.keyboard.press("Escape");

  // the user signs in with it and is forced to change it
  const eng = await browser.newPage();
  await login(eng, "new.engineer", otp, /\/change-password$/);
  await eng.goto("/field");
  await expect(eng).toHaveURL(/\/change-password$/);
  await eng.getByLabel("كلمة المرور الحالية").fill(otp);
  await eng.getByLabel("كلمة المرور الجديدة", { exact: true }).fill(PASSWORD);
  await eng.getByLabel("أكّد كلمة المرور الجديدة").fill(PASSWORD);
  await eng.getByRole("button", { name: "حفظ كلمة المرور" }).click();
  await expect(eng).toHaveURL(/\/field$/);

  // role change with a reason revokes the engineer's session
  await owner.reload();
  await owner
    .getByTestId("user-row-new.engineer")
    .getByRole("button", { name: /إجراءات/ })
    .click();
  await owner.getByRole("menuitem", { name: "غيّر الدور" }).click();
  await owner.getByLabel("الدور الجديد").selectOption("STOREKEEPER");
  await owner.getByLabel("السبب").fill("تجربة آلية: نقل للمخازن");
  await owner.getByRole("button", { name: "تأكيد" }).click();
  await expect(owner.getByText("اتغيّر الدور وكل جلسات المستخدم اتقفلت")).toBeVisible();

  await eng.goto("/field");
  await expect(eng).toHaveURL(/\/login/);

  // restore the seed account
  await owner
    .getByTestId("user-row-new.engineer")
    .getByRole("button", { name: /إجراءات/ })
    .click();
  await owner.getByRole("menuitem", { name: "غيّر الدور" }).click();
  await owner.getByLabel("الدور الجديد").selectOption("SITE_ENGINEER");
  await owner.getByLabel("السبب").fill("تجربة آلية: رجوع");
  await owner.getByRole("button", { name: "تأكيد" }).click();
  await expect(owner.getByText("اتغيّر الدور وكل جلسات المستخدم اتقفلت")).toBeVisible();

  // the audit log shows both kinds of entries
  await owner.goto("/audit");
  await expect(owner.getByRole("cell", { name: "تغيير دور" }).first()).toBeVisible();
  await expect(owner.getByRole("cell", { name: "دخول" }).first()).toBeVisible();
});
