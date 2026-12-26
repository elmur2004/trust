import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

/**
 * Nobody is sent to a page they can't use. From each role's home, every kind of link on every kind of page opens: no
 * 404, no error screen, no silent bounce to the home page. So does every notification the role has received, and every
 * download answers.
 */
const ROLES = [
  { who: "owner", user: "amr", home: /\/dashboard$/, width: 1440 },
  { who: "manager", user: "mahmoud", home: /\/dashboard$/, width: 1440 },
  { who: "accountant", user: "ahmed.acc", home: /\/dashboard$/, width: 1440 },
  { who: "site engineer", user: "shaimaa", home: /\/field$/, width: 390 },
  { who: "storekeeper", user: "hassan.store", home: /\/field$/, width: 390 },
  { who: "designer", user: "nour", home: /\/field$/, width: 390 },
  { who: "client", user: "karim.villa", home: /\/portal(\/\w+)?$/, width: 390 },
];

/** /clients/<id>?tab=visits and /clients/<other id>?tab=visits are the same kind of page */
function kindOf(href: string) {
  const u = new URL(href);
  const path = u.pathname.replace(/\/[a-z0-9]{20,}(?=\/|$)/g, "/:id");
  const tab = u.searchParams.get("tab") ?? u.searchParams.get("type") ?? "";
  return `${path}?${[...new Set(u.searchParams.keys())].sort().join("&")}#${tab}`;
}

/** what is wrong with this page for this person, or null */
async function open(page: Page, href: string): Promise<string | null> {
  const wanted = new URL(href);
  const res = await page.goto(href, { waitUntil: "domcontentloaded" });
  if (!res) return null; // the same page with another #anchor
  if (res.status() >= 400) return `answered ${res.status()}`;
  // a page behind the loading skeleton gets its heading, or its redirect, a moment later
  const heading = await page
    .locator("h1")
    .first()
    .waitFor({ state: "attached", timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  const got = new URL(page.url());
  // a chat's own address opens the project's chat tab
  if (/^\/chats\/[a-z0-9]{20,}$/.test(wanted.pathname) && /\/projects\/[a-z0-9]{20,}\/chat$/.test(got.pathname))
    return null;
  if (!got.pathname.startsWith(wanted.pathname)) return `went to ${got.pathname}`;
  if (!heading) return "has no heading (error screen?)";
  return null;
}

for (const role of ROLES) {
  test(`every link the ${role.who} sees opens`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: role.width, height: 900 });
    await login(page, role.user, undefined, role.home);
    const origin = new URL(page.url()).origin;
    const queue: { href: string; from: string }[] = [{ href: page.url(), from: "home" }];
    const seen = new Set([kindOf(page.url())]);
    const broken: string[] = [];
    let opened = 0;

    const inbox = await page.request.get("/api/notifications");
    expect(inbox.ok()).toBe(true);
    const { data } = (await inbox.json()) as { data: { items: { url: string | null }[] } };
    for (const url of new Set(data.items.map((n) => n.url)))
      if (url) queue.push({ href: new URL(url, origin).href, from: "notification" });

    while (queue.length > 0) {
      const { href, from } = queue.shift()!;
      const problem = await open(page, href);
      opened += 1;
      if (problem) {
        broken.push(`${href.replace(origin, "")} (from ${from}) ${problem}`);
        continue;
      }
      const here = new URL(page.url()).pathname;
      for (const next of await page.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).href))) {
        if (!next.startsWith(`${origin}/`) || seen.has(kindOf(next))) continue;
        seen.add(kindOf(next));
        if (!new URL(next).pathname.startsWith("/api/")) queue.push({ href: next, from: here });
        else {
          const file = await page.request.get(next, { timeout: 60_000, maxRetries: 2 });
          if (file.status() >= 400) broken.push(`${next.replace(origin, "")} (from ${here}) answered ${file.status()}`);
        }
      }
    }
    expect(broken, `${opened} pages opened`).toEqual([]);
    expect(opened).toBeGreaterThan(role.width === 1440 ? 25 : 5);
  });
}
