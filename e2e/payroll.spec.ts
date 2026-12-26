import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { login } from "./helpers";

/**
 * Phase 8 acceptance (docs/modules/08-payroll.md): the October run goes accountant → manager (sends it back with a
 * comment) → accountant → manager → owner, who opens the 48 h dispute window; the payslip shows its evidence and the
 * exports are available after approval.
 */
const q = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => {
  const c = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query<T>(sql, params)).rows;
  } finally {
    await c.end();
  }
};
const octoberRun = async () =>
  (
    await q<{ id: string; status: string }>(
      `SELECT "id", "status"::text AS status FROM "PayrollRun" WHERE "periodYear" = 2026 AND "periodMonth" = 10`,
    )
  )[0];

async function as(browser: Browser, username: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, username, undefined, /\/dashboard$/);
  return page;
}

test.describe("payroll review chain (phase 8)", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(150_000);

  test("accountant → manager sends back → accountant → manager → owner approval opens the window", async ({
    browser,
    page,
  }) => {
    const run = await octoberRun();
    test.skip(!run || run.status !== "COMPUTED", "the seeded October run is past review on this DB");
    await login(page, "ahmed.acc", undefined, /\/dashboard$/);
    await page.goto("/payroll");
    await page.getByRole("link", { name: "مرتبات 10/2026" }).click();
    await expect(page.getByRole("heading", { name: /محتاجين نظرة/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /الباقي سليم/ })).toBeVisible();
    await page.getByRole("button", { name: "خلصت مراجعتي" }).click();
    await expect(page.getByText("اتراجع", { exact: true })).toBeVisible({ timeout: 20_000 });

    const mgr = await as(browser, "mahmoud");
    await mgr.goto(`/payroll/${run!.id}`);
    await mgr.getByRole("button", { name: "رجّعه للمحاسب" }).click();
    const dlg = mgr.getByRole("dialog", { name: "رجّعه للمحاسب" });
    await dlg.getByLabel("اكتب إيه اللي محتاج يتصلح").fill("راجع خصم غياب يوم 12 مع م. شيماء");
    await dlg.getByRole("button", { name: "رجّعه للمحاسب" }).click();
    await expect(mgr.getByText("رجع للمحاسب", { exact: true })).toBeVisible({ timeout: 20_000 });

    await page.reload();
    await expect(page.getByText("راجع خصم غياب يوم 12 مع م. شيماء")).toBeVisible();
    await page.getByRole("button", { name: "علّم كمحلول" }).first().click();
    await expect(page.getByRole("button", { name: "علّم كمحلول" })).toHaveCount(0, { timeout: 20_000 });
    await page.getByRole("button", { name: "خلصت مراجعتي" }).click();
    await expect(page.getByText("اتراجع", { exact: true })).toBeVisible({ timeout: 20_000 });

    await mgr.reload();
    await mgr.getByRole("button", { name: "المراجعة تمام" }).click();
    await expect(mgr.getByText("اتراجع", { exact: true })).toBeVisible({ timeout: 20_000 });
    await mgr.context().close();

    const owner = await as(browser, "amr");
    await owner.goto(`/payroll/${run!.id}`);
    await owner.getByRole("button", { name: "اعتماد المرتبات" }).click();
    await expect(owner.getByText("اتعتمدت؛ الموظفين يقدروا يشوفوا قسايمهم")).toBeVisible({ timeout: 20_000 });
    await owner.reload();
    await expect(owner.getByText(/الاعتراضات مفتوحة لحد/)).toBeVisible();
    await owner.context().close();
    expect((await octoberRun())!.status).toBe("DISPUTE_WINDOW");
  });

  test("a payslip shows its evidence; exports after approval", async ({ page }) => {
    const run = await octoberRun();
    test.skip(
      !run || !["DISPUTE_WINDOW", "LOCKED", "PAID"].includes(run.status),
      "the October run is not approved yet",
    );
    await login(page, "ahmed.acc", undefined, /\/dashboard$/);
    await page.goto(`/payroll/${run!.id}`);
    await page
      .getByRole("link", { name: /م\. شيماء علي/ })
      .first()
      .click();
    await expect(page.getByText("غياب — 12/10")).toBeVisible();
    await expect(page.getByText(/أوفر تايم 120 دقيقة/)).toBeVisible();
    await expect(page.getByText("خصم من رصيد العهدة")).toBeVisible();
    for (const kind of ["bank", "cash", "journal"]) {
      const r = await page.request.get(`/api/payroll/${run!.id}/export/${kind}`);
      expect(r.status()).toBe(200);
      expect(r.headers()["content-type"]).toContain("spreadsheetml");
    }
  });
});
