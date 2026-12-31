import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fieldNavFor } from "@/app/(field)/field/_nav";
import { APPS, appHref, appsFor } from "@/app/(staff)/_nav";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import type { Role } from "@/lib/auth/permissions";
import { canOpenPath } from "@/lib/auth/routing";
import { AppBar } from "../app-bar";
import { AppGrid } from "../app-grid";
import { FieldShell } from "../field-shell";
import { activeNav, appBadge } from "../nav-active";
import { PortalShell } from "../portal-shell";

const nav = vi.hoisted(() => ({ pathname: "/dashboard" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: (p: { src: string; alt: string }) => <img src={p.src} alt={p.alt} />,
}));
vi.mock("@/modules/users/actions", () => ({ setLocaleAction: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut: vi.fn() } }));

const render = (node: React.ReactNode, locale: "ar" | "en" = "ar") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "ar" ? ar : en} timeZone="Africa/Cairo">
      <div dir={locale === "ar" ? "rtl" : "ltr"}>{node}</div>
    </NextIntlClientProvider>,
  );

/** Physical direction utilities break RTL (same list as the ESLint rule). */
const PHYSICAL =
  /class="[^"]*(?:^|\s)-?(?:ml|mr|pl|pr|left|right|rounded-l|rounded-r|border-l|border-r|text-left|text-right)(?:-|\s|")/;

describe("the launcher", () => {
  const tiles = (role: Role, badges = {}) =>
    appsFor(role).map((a) => ({
      key: a.key,
      href: appHref(a),
      label: (ar.nav.apps as Record<string, string>)[a.key]!,
      icon: a.icon,
      badge: appBadge(a, badges),
    }));

  it("shows the owner one icon per app, each opening its icons or its only page", () => {
    const html = render(<AppGrid tone="ink" label="القائمة الرئيسية" tiles={tiles("OWNER", { approvals: 3 })} />);
    for (const label of ["المبيعات", "المقايسات", "المشاريع", "المخازن", "الموارد البشرية", "المالية", "الإعدادات"])
      expect(html).toContain(label);
    expect(html).toContain('href="/home/sales"'); // several pages: its icons
    expect(html).toContain('href="/approvals"'); // one page: straight to it
    expect(html).toContain("مستني منك </span>3"); // work waiting
    expect(html).not.toMatch(PHYSICAL);
    expect(html).toMatchSnapshot();
  });

  it("puts the way back and the app's other pages in the top bar", () => {
    nav.pathname = "/finance/bills/new";
    const html = render(<AppBar apps={appsFor("OWNER")} badges={{ approvals: 2 }} home="/home" />);
    expect(html).toContain('href="/home"');
    expect(html).toContain("مستني منك 2");
    expect(html).toContain("المالية");
    expect(html).toContain("صفحات المالية"); // the menu of its pages
    expect(html).not.toMatch(PHYSICAL);
  });

  it("offers no menu for an app with one page, and no way back on the first screen", () => {
    nav.pathname = "/approvals";
    const one = render(<AppBar apps={appsFor("OWNER")} home="/home" />);
    expect(one).toContain("الموافقات");
    expect(one).not.toContain("صفحات");
    nav.pathname = "/home";
    const first = render(<AppBar apps={appsFor("OWNER")} home="/home" />);
    expect(first).toContain("TRUST");
    expect(first).not.toContain('href="/home"');
    nav.pathname = "/dashboard";
  });
});

describe("field shell", () => {
  const renderField = (role: Role) =>
    render(
      <FieldShell user={{ name: "م. شيماء علي", role }} items={fieldNavFor(role)}>
        <p>content</p>
      </FieldShell>,
    );

  it("renders the engineer bottom nav with five tabs and 48 px+ targets", () => {
    const html = renderField("SITE_ENGINEER");
    for (const label of ["اليوم", "التاسكات", "المخزن", "العهدة", "المزيد"]) expect(html).toContain(label);
    expect(html.match(/min-h-14/g)?.length).toBe(5);
    expect(html).not.toMatch(PHYSICAL);
    expect(html).toMatchSnapshot();
  });

  it("keeps the tab a sub-page was opened from marked", () => {
    const current = (path: string) => {
      nav.pathname = path;
      const tab = renderField("SITE_ENGINEER").match(/<a href="([^"]+)" aria-current="page"/)?.[1];
      nav.pathname = "/dashboard";
      return tab;
    };
    expect(current("/field")).toBe("/field");
    expect(current("/field/morning")).toBe("/field");
    expect(current("/field/photos")).toBe("/field/tasks");
    expect(current("/field/payslip/abc")).toBe("/field/more");
  });

  it("hides tabs the role cannot use", () => {
    expect(fieldNavFor("STOREKEEPER").map((i) => i.key)).toEqual(["today", "tasks", "store", "more"]);
    expect(fieldNavFor("DESIGNER").map((i) => i.key)).toEqual(["today", "more"]);
  });
});

describe("portal shell", () => {
  it("renders the pill nav with only progress active", () => {
    nav.pathname = "/portal";
    const html = render(
      <PortalShell user={{ name: "أ. كريم سامي" }}>
        <p>content</p>
      </PortalShell>,
    );
    for (const label of ["المتابعة", "المقايسة", "الصور", "الشات", "الفواتير"]) expect(html).toContain(label);
    expect(html.match(/aria-current="page"/g)?.length).toBe(1);
    expect(html).not.toMatch(PHYSICAL);
    expect(html).toMatchSnapshot();
    nav.pathname = "/dashboard";
  });
});

describe("activeNav", () => {
  const apps = appsFor("OWNER");
  const at = (path: string | null) => {
    const here = activeNav(path, apps);
    return here ? [here.app.key, here.page?.key ?? null] : null;
  };
  it("marks one page, the closest one, on every address under it", () => {
    expect(at("/clients/abc")).toEqual(["sales", "clients"]);
    expect(at("/settings/users")).toEqual(["settings", "users"]);
    expect(at("/settings")).toEqual(["settings", "settings"]);
    expect(at("/estimates/templates")).toEqual(["estimates", "estimateTemplates"]);
    expect(at("/estimates/abc/v/2/takeoff")).toEqual(["estimates", "estimates"]);
    expect(at("/payroll/run1")).toEqual(["hr", "payroll"]);
    expect(at("/custody/emp1")).toEqual(["finance", "custody"]);
    expect(at("/home/hr")).toEqual(["hr", null]);
    expect(at("/nowhere")).toBeNull();
    expect(at(null)).toBeNull();
  });
});

describe("appsFor", () => {
  const keys = (role: Role) => appsFor(role).flatMap((a) => a.pages.map((p) => p.key));

  it("names every app and page, and no page twice", () => {
    const all = APPS.flatMap((a) => a.pages);
    expect(new Set(all.map((p) => p.key)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.href)).size).toBe(all.length);
    for (const m of [ar, en]) {
      const labels = m.nav as unknown as Record<string, unknown>;
      for (const p of all) expect(typeof labels[p.key], p.key).toBe("string");
      expect(Object.keys(m.nav.apps).sort()).toEqual(APPS.map((a) => a.key).sort());
    }
  });

  it("only offers pages the role's shell opens", () => {
    for (const role of ["OWNER", "MANAGER", "ACCOUNTANT", "STOREKEEPER"] as Role[])
      for (const a of appsFor(role)) for (const p of a.pages) expect(canOpenPath(role, p.href), p.href).toBe(true);
  });

  it("owner sees everything", () => {
    expect(keys("OWNER")).toEqual(
      expect.arrayContaining(["dashboard", "users", "audit", "payroll", "invoices", "items", "inventory"]),
    );
  });

  it("accountant sees finance and client accounts but not the audit log, tasks or importing an estimate", () => {
    expect(keys("ACCOUNTANT")).toEqual(expect.arrayContaining(["invoices", "custody", "payroll", "users"]));
    for (const key of ["audit", "tasks", "estimateImport"]) expect(keys("ACCOUNTANT")).not.toContain(key);
  });

  it("storekeeper only gets the stores page in the staff shell", () => {
    expect(keys("STOREKEEPER")).toEqual(["inventory"]);
  });

  it("field roles and clients get no staff navigation", () => {
    for (const role of ["SITE_ENGINEER", "DESIGNER", "CLIENT"] as Role[]) expect(keys(role)).toEqual([]);
  });
});
