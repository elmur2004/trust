/**
 * The pages the service worker keeps on the phone: put there so a screen opens without signal, and thrown away with
 * the cached reads when the person signs out or somebody else appears, because they carry that person's amounts.
 * Queued writes are not touched: they belong to their owner. Browser-only.
 */
import { fieldDb } from "./outbox/db";

/** The service worker's cache of field pages (sw.ts). */
export const PAGES_CACHE = "field-pages";

/** Kept since the app was opened: once is enough, the service worker refreshes a page each time it is visited. */
const kept = new Set<string>();

export async function forgetPages() {
  kept.clear();
  await Promise.all([
    typeof caches === "undefined" ? null : caches.delete(PAGES_CACHE).catch(() => false),
    fieldDb()
      .cache.clear()
      .catch(() => undefined), // no local store on this device
  ]);
}

/**
 * Keeps these pages and the scripts they need. Next's own navigation fetches page data, not the page, so without this
 * a screen opened only by tapping a link would not open later without signal.
 */
export async function keepPages(urls: string[]) {
  if (typeof caches === "undefined" || !navigator.serviceWorker?.controller) return;
  for (const url of urls.filter((u) => !kept.has(u))) {
    try {
      const res = await fetch(url);
      if (!res.ok || res.redirected) continue; // a redirect can't answer a navigation
      const html = res.clone();
      await (await caches.open(PAGES_CACHE)).put(url, res);
      kept.add(url);
      const scripts = new Set((await html.text()).match(/\/_next\/static\/[^"'\\\s<>]+\.(?:js|css)/g));
      await Promise.all([...scripts].map((s) => fetch(s).catch(() => undefined)));
    } catch {
      return; // no signal: what was kept before stays
    }
  }
}
