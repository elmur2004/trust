import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { login } from "./helpers";

/**
 * Phase 7 acceptance (docs/modules/12, 13, 14, 09): the accountant approves a pending custody spend; a lock taken
 * from a suggestion leaves the client only the invoice card (data routes answer 423) until it is released; a
 * payment that pays the lock's invoice releases it by itself; the client chat is live without a reload.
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
const projectId = async (code: string) =>
  (await q<{ id: string }>(`SELECT "id" FROM "Project" WHERE "code" = $1`, [code]))[0]!.id;
const activeLock = async (pid: string) =>
  (await q<{ id: string }>(`SELECT "id" FROM "PortalLock" WHERE "projectId" = $1 AND "releasedAt" IS NULL`, [pid]))
    .length > 0;

async function as(browser: Browser, username: string, home: RegExp): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, username, undefined, home);
  return page;
}

test.describe("custody, finance, portal lock and chat (phase 7)", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);

  test("the accountant approves a pending spend from the account sheet", async ({ browser, page }) => {
    const villa = await projectId("PRJ-2026-0001");
    const eng = await as(browser, "shaimaa", /\/field$/);
    const r = await eng.request.post("/api/v1/field/custody", {
      data: {
        projectId: villa,
        amount: "33",
        category: "نقل",
        noReceiptReason: "e2e مراجعة المحاسب",
        clientMutationId: randomUUID(),
      },
    });
    expect(r.status()).toBe(201);
    await eng.context().close();

    await login(page, "ahmed.acc", undefined, /\/dashboard$/);
    await page.goto("/custody");
    await page.getByRole("link", { name: "م. شيماء علي" }).click();
    await expect(page.getByRole("heading", { name: /مستني مراجعة/ })).toBeVisible();
    await page
      .getByRole("checkbox", { name: /نقل 33\.00/ })
      .first()
      .check();
    await page.getByRole("button", { name: "قبول المختار (1)" }).click();
    await expect(page.getByText("اتراجع 1")).toBeVisible({ timeout: 20_000 });
  });

  test("lock from a suggestion → the client sees only the invoice card (423 on data) → release", async ({
    browser,
    page,
  }) => {
    const villa = await projectId("PRJ-2026-0001");
    test.skip(await activeLock(villa), "the villa portal is already locked on this DB");
    await login(page, "ahmed.acc", undefined, /\/dashboard$/);
    await page.goto("/finance/locks");
    await page.getByRole("button", { name: "راجع القواعد دلوقتي" }).click();
    await expect(page.getByText("اتراجعت القواعد")).toBeVisible({ timeout: 20_000 });
    const card = page.getByRole("region", { name: "فيلا الشروق — تشطيب كامل — فاتورة متأخرة" });
    await card.waitFor({ timeout: 10_000 }).catch(() => null);
    test.skip(!(await card.isVisible().catch(() => false)), "no open suggestion for the villa on this DB");
    await card.getByRole("button", { name: "قفل البوابة" }).click();
    const dlg = page.getByRole("dialog", { name: /قفل بوابة فيلا الشروق/ });
    await dlg.getByLabel("رسالة للعميل (اختياري)").fill("برجاء سداد الدفعة المتأخرة");
    await dlg.getByRole("button", { name: "قفل البوابة" }).click();
    await expect(page.getByText("البوابة اتقفلت")).toBeVisible({ timeout: 20_000 });

    const client = await as(browser, "karim.villa", /\/portal/);
    await client.goto(`/portal/${villa}/gallery`);
    const lockCard = client.getByRole("region", { name: "المتابعة متوقفة لحد سداد المستحق" });
    await expect(lockCard).toBeVisible();
    await expect(lockCard.getByText("برجاء سداد الدفعة المتأخرة")).toBeVisible();
    expect((await client.request.get(`/api/media/zip?projectId=${villa}`)).status()).toBe(423);
    const conv = (
      await q<{ id: string }>(`SELECT "id" FROM "Conversation" WHERE "projectId" = $1 AND "kind" = 'CLIENT'`, [villa])
    )[0]!.id;
    expect((await client.request.get(`/api/chat/${conv}/messages`)).status()).toBe(423);

    await page.reload();
    const row = page.getByRole("listitem").filter({ hasText: "فيلا الشروق — تشطيب كامل" });
    await row.getByRole("button", { name: "فتح البوابة" }).click();
    const reason = page.getByRole("dialog", { name: "فتح البوابة" });
    await reason.getByLabel("سبب الفتح").fill("العميل وعد بالسداد بكرة");
    await reason.getByRole("button", { name: "فتح البوابة" }).click();
    await expect(page.getByText("البوابة اتفتحت", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(row).toBeHidden();

    await client.reload();
    await expect(lockCard).toBeHidden();
    expect((await client.request.get(`/api/chat/${conv}/messages`)).status()).toBe(200);
    await client.context().close();
  });

  test("a payment that pays the lock's invoice releases the portal by itself", async ({ browser, page }) => {
    const flat = await projectId("PRJ-2026-0002");
    test.skip(!(await activeLock(flat)), "the seeded flat lock was already released by an earlier run");
    const client = await as(browser, "mona.zag", /\/portal/);
    await client.goto(`/portal/${flat}`);
    const lockCard = client.getByRole("region", { name: "المتابعة متوقفة لحد سداد المستحق" });
    await expect(lockCard).toBeVisible();

    // everything the client still owes (oldest due first pays the lock's invoice too)
    const [{ open }] = (await q<{ open: string }>(
      `SELECT COALESCE(sum("total" - "paidAmount"), 0)::text AS open FROM "Invoice"
       WHERE "clientId" = (SELECT "clientId" FROM "Project" WHERE "id" = $1) AND "status" IN ('ISSUED', 'PARTIALLY_PAID')`,
      [flat],
    )) as [{ open: string }];
    await login(page, "ahmed.acc", undefined, /\/dashboard$/);
    await page.goto("/finance/payments");
    await page.getByRole("button", { name: "تسجيل دفعة" }).click();
    const dlg = page.getByRole("dialog", { name: "تسجيل دفعة" });
    await dlg.getByRole("combobox", { name: "العميل" }).fill("منى");
    await page.getByRole("option", { name: /منى فؤاد/ }).click();
    await dlg.getByLabel("المبلغ").fill(open);
    await dlg.getByLabel("طريقة الدفع").selectOption({ label: "إنستاباي" });
    await dlg.getByLabel("إيصال الدفع", { exact: true }).setInputFiles({
      name: "instapay.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(`%PDF-1.4\n% ${randomUUID()}\n%%EOF\n`),
    });
    await expect(dlg.getByText("instapay.pdf")).toBeVisible({ timeout: 20_000 });
    await dlg.getByRole("button", { name: "تسجيل دفعة" }).click();
    await expect(page.getByText("اتسجلت الدفعة — البوابة اتفتحت تلقائي")).toBeVisible({ timeout: 20_000 });

    await client.reload();
    await expect(lockCard).toBeHidden();
    expect(await activeLock(flat)).toBe(false);
    await client.context().close();
  });

  test("client chat is live: staff and client see each other's messages without a reload", async ({
    browser,
    page,
  }) => {
    const villa = await projectId("PRJ-2026-0001");
    test.skip(await activeLock(villa), "the villa portal is locked on this DB");
    await login(page, "mahmoud", undefined, /\/dashboard$/);
    await page.goto(`/projects/${villa}/chat?kind=CLIENT`);
    const client = await as(browser, "karim.villa", /\/portal/);
    await client.goto(`/portal/${villa}/chat`);
    const box = (p: Page) => p.getByRole("textbox", { name: "اكتب رسالة…" });
    await expect(box(client)).toBeVisible();
    // the internal chat never reaches the client
    await expect(client.getByText("يا شيماء، محارة الدور الأول هتخلص إمتى؟")).toHaveCount(0);

    const fromStaff = `e2e من المكتب ${Date.now()}`;
    await box(page).fill(fromStaff);
    await page.getByRole("button", { name: "إرسال" }).click();
    await expect(client.getByText(fromStaff)).toBeVisible({ timeout: 20_000 });

    const fromClient = `e2e من العميل ${Date.now()}`;
    await box(client).fill(fromClient);
    await client.getByRole("button", { name: "إرسال" }).click();
    await expect(page.getByText(fromClient)).toBeVisible({ timeout: 20_000 });
    await client.context().close();
  });
});
