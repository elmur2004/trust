/** The way back from "change password", and a title of its own on every page. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import { ChangePasswordForm } from "../change-password/change-password-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/modules/users/actions", () => ({ changePasswordAction: vi.fn() }));

const form = (canGoBack: boolean) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      <ChangePasswordForm home="/field" canGoBack={canGoBack} />
    </NextIntlClientProvider>,
  );

describe("change password", () => {
  it("has a way back only when it was not forced", () => {
    expect(form(true)).toContain('href="/field"');
    expect(form(false)).not.toContain('href="/field"');
  });
});

const APP = join(process.cwd(), "src/app");
const pages = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? pages(join(dir, e.name)) : e.name === "page.tsx" ? [join(dir, e.name)] : [],
  );
/** Pages that only send the reader elsewhere have nothing to name. */
const REDIRECT_ONLY = /redirect\(.*\);\s*\}\s*$/;

describe("page titles", () => {
  it("every page has its own, from the message files", () => {
    const missing = pages(APP).filter((file) => {
      const source = readFileSync(file, "utf8");
      return !REDIRECT_ONLY.test(source) && !source.includes("generateMetadata");
    });
    expect(missing).toEqual([]);
  });

  it("every title key exists in both languages", () => {
    const lookup = (messages: object, path: string) =>
      path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages);
    for (const file of pages(APP))
      for (const [, ns, key] of readFileSync(file, "utf8").matchAll(/titleFrom\("([\w.]+)", "([\w.]+)"\)/g))
        for (const messages of [ar, en]) expect(lookup(messages, `${ns}.${key}`), `${file} ${ns}.${key}`).toBeTruthy();
  });
});
