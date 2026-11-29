import { expect, test } from "@playwright/test";
import pg from "pg";
import { login } from "./helpers";

/**
 * Phase 8 acceptance at 390 px: during the dispute window the engineer opens her own payslip, disputes a line
 * (through the outbox), the accountant answers, and she sees the reply.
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

test.describe("payslip dispute @390px (phase 8)", () => {
  test.setTimeout(120_000);

  test("own payslip → dispute a line → the accountant answers → the reply shows", async ({ page, browser }) => {
    const [run] = await q<{ id: string; status: string; open: boolean }>(
      `SELECT "id", "status"::text AS status, ("disputeWindowEndsAt" > now()) AS open
       FROM "PayrollRun" WHERE "periodYear" = 2026 AND "periodMonth" = 10`,
    );
    test.skip(!run || run.status !== "DISPUTE_WINDOW" || !run.open, "the October run is not in its dispute window");
    const [{ n }] = (await q<{ n: string }>(
      `SELECT count(*)::text AS n FROM "PayrollDispute" d JOIN "PayslipLine" l ON l."id" = d."payslipLineId"
       WHERE l."label" = 'غياب — 12/10' AND d."status" = 'PENDING'`,
    )) as [{ n: string }];
    test.skip(n !== "0", "the absence line already has an open dispute on this DB");

    await login(page, "shaimaa", undefined, /\/field$/);
    await page.goto("/field/more");
    await page.getByRole("link", { name: /قسيمة المرتب/ }).click();
    await page.getByRole("link", { name: /مرتب 10\/2026/ }).click();
    await expect(page.getByText(/تقدر تعترض لحد/)).toBeVisible();
    const row = page.getByRole("listitem").filter({ hasText: "غياب — 12/10" });
    await row.getByRole("button", { name: "اعتراض" }).click();
    const sheet = page.getByRole("dialog", { name: /اعتراض على/ });
    const reason = `e2e كنت في مأمورية عند المورد ${Date.now()}`;
    await sheet.getByLabel("اكتب سبب الاعتراض").fill(reason);
    await sheet.getByRole("button", { name: "ابعت الاعتراض" }).click();
    await expect(sheet).toBeHidden({ timeout: 20_000 });
    await expect(row.getByText("مستني رد")).toBeVisible({ timeout: 20_000 });

    const acc = await (await browser.newContext()).newPage();
    await login(acc, "ahmed.acc", undefined, /\/dashboard$/);
    await acc.goto(`/payroll/${run!.id}`);
    const item = acc.getByRole("listitem").filter({ hasText: reason });
    await item.getByRole("button", { name: "رد" }).click();
    const dlg = acc.getByRole("dialog", { name: "رد" });
    await dlg.getByText("رفض", { exact: true }).click();
    await dlg.getByLabel("الرد").fill("المأمورية مش متسجلة؛ ابعت الإذن للمدير");
    await dlg.getByRole("button", { name: "رد" }).click();
    await expect(dlg).toBeHidden({ timeout: 20_000 });
    await acc.context().close();

    await page.reload();
    await expect(page.getByText("رد المحاسب: المأمورية مش متسجلة؛ ابعت الإذن للمدير").first()).toBeVisible();
  });
});
