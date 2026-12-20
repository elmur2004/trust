import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fieldNavFor } from "@/app/(field)/field/_nav";
import { navFor } from "@/app/(staff)/_nav";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import type { Role } from "@/lib/auth/permissions";
import { FieldShell } from "../field-shell";
import { activeNavKey } from "../nav-active";
import { PortalShell } from "../portal-shell";
import { StaffSidebar } from "../staff-sidebar";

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

describe("staff shell", () => {
  const renderSidebar = (role: Role, locale: "ar" | "en" = "ar") =>
    render(<StaffSidebar groups={navFor(role)} collapsed={false} />, locale);

  it("renders the owner sidebar in Arabic with every group", () => {
    const html = renderSidebar("OWNER");
    for (const label of [
      "الرئيسية",
      "المبيعات",
      "المقايسات",
      "المشاريع",
      "المخازن",
      "الموارد البشرية",
      "المالية",
      "الإعدادات",
    ]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('aria-current="page"'); // /dashboard is active
    expect(html).not.toMatch(PHYSICAL);
    expect(html).toMatchSnapshot();
  });

  it("renders English labels for the en locale", () => {
    const html = renderSidebar("OWNER", "en");
    expect(html).toContain("Dashboard");
    expect(html).toContain('dir="ltr"');
  });

  it("links every module once all phases have landed (no soon items left)", () => {
    const html = renderSidebar("OWNER");
    expect(html).not.toContain("قريبًا");
    expect(html).toContain('href="/payroll"');
    expect(html).toContain('href="/hr/employees"');
    expect(html).toContain('href="/estimates"');
    expect(html).toContain('href="/settings/users"');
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

describe("activeNavKey", () => {
  const groups = navFor("OWNER");
  it("marks one section, the closest one, on every page under it", () => {
    expect(activeNavKey("/clients/abc", groups)).toBe("clients");
    expect(activeNavKey("/settings/users", groups)).toBe("users");
    expect(activeNavKey("/settings", groups)).toBe("settings");
    expect(activeNavKey("/nowhere", groups)).toBeNull();
    expect(activeNavKey(null, groups)).toBeNull();
  });
});

describe("navFor", () => {
  const keys = (role: Role) => navFor(role).flatMap((g) => g.items.map((i) => i.key));

  it("owner sees everything", () => {
    expect(keys("OWNER")).toEqual(
      expect.arrayContaining(["dashboard", "users", "audit", "payroll", "finance", "catalog", "inventory"]),
    );
  });

  it("accountant sees finance and client accounts but not the audit log or tasks", () => {
    expect(keys("ACCOUNTANT")).toEqual(expect.arrayContaining(["finance", "custody", "payroll", "users"]));
    expect(keys("ACCOUNTANT")).not.toContain("audit");
    expect(keys("ACCOUNTANT")).not.toContain("tasks");
  });

  it("storekeeper only gets the stores page in the staff shell", () => {
    expect(keys("STOREKEEPER")).toEqual(["inventory"]);
  });

  it("field roles and clients get no staff navigation", () => {
    for (const role of ["SITE_ENGINEER", "DESIGNER", "CLIENT"] as Role[]) expect(keys(role)).toEqual([]);
  });
});
