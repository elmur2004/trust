/**
 * HTML → PDF with Playwright Chromium (the only reliable Arabic shaping). One browser per process, one page per
 * job; fonts are inlined so `document.fonts.ready` resolves without network.
 */
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium, type Browser } from "playwright-core";

let browser: Promise<Browser> | null = null;

function getBrowser() {
  browser ??= chromium
    .launch({
      headless: true,
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ["--font-render-hinting=none"],
    })
    .catch((e: unknown) => {
      browser = null;
      throw e;
    });
  return browser;
}

export const toHtml = (el: ReactElement) => `<!doctype html>${renderToStaticMarkup(el)}`;

export async function htmlToPdf(html: string): Promise<Buffer> {
  const page = await (await getBrowser()).newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
  } finally {
    await page.close();
  }
}

/** PNG of the first page area (visual checks in tests). */
export async function htmlToPng(html: string): Promise<Buffer> {
  const page = await (await getBrowser()).newPage({ viewport: { width: 794, height: 1123 } });
  try {
    await page.emulateMedia({ media: "print" });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return await page.screenshot({ fullPage: false });
  } finally {
    await page.close();
  }
}

export async function closeBrowser() {
  if (browser) await (await browser).close();
  browser = null;
}
