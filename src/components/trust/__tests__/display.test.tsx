import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import { dmy } from "@/lib/time";
import { FileInput } from "@/components/ui/file-input";
import { Field, Input } from "@/components/ui/input";
import { DateText } from "../date-text";
import { MoneyText } from "../money-text";
import { SubNav } from "../sub-nav";
import { SumList, SumRow } from "../sum-list";
import { Table, TBody, Td, Th, THead, Tr } from "../table";
import { ListEmpty } from "../url-filters";

const nav = vi.hoisted(() => ({ pathname: "/payroll", params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const html = (node: React.ReactNode, locale: "ar" | "en" = "ar") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "ar" ? ar : en} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );
const text = (node: React.ReactNode, locale: "ar" | "en" = "ar") => html(node, locale).replace(/<[^>]+>/g, "");

describe("form fields", () => {
  it("asks for a file in the app's words, and reads the picked one's name with the field", () => {
    const field = (file: File | null, locale?: "ar" | "en") =>
      html(
        <Field id="book" label="الملف" hint="إكسيل">
          <FileInput id="book" accept=".xlsx" file={file} onFile={() => {}} />
        </Field>,
        locale,
      );
    const said = (page: string) => {
      const ids = /<input[^>]*aria-describedby="([^"]*)"/.exec(page)![1]!.split(" ");
      return ids.map((id) =>
        page
          .split(`id="${id}"`)[1]!
          .replace(/^[^>]*>/, "")
          .split(/<input|<\/p>/)[0]!
          .replace(/<[^>]+>/g, ""),
      );
    };
    expect(field(null)).toMatch(/<input[^>]*type="file"/);
    expect(said(field(null))).toEqual(["إكسيل", "اختار ملف أو اسحبه هنا"]);
    expect(said(field(null, "en"))[1]).toBe("Choose a file or drop it here");
    const picked = field(new File(["x"], "حصر شقة.xlsx"));
    expect(said(picked)).toEqual(["إكسيل", "حصر شقة.xlsx"]);
    expect(picked).toContain('aria-label="شيل حصر شقة.xlsx"');
  });
  it("reads the hint, or the error instead of it, with the control", () => {
    const field = (error?: string) => (
      <Field id="due" label="الاستحقاق" hint="بعد أسبوع" error={error}>
        <Input id="due" />
      </Field>
    );
    expect(html(field())).toMatch(/<input[^>]*aria-describedby="due-hint"/);
    expect(html(field("مطلوب"))).toMatch(/<input[^>]*aria-describedby="due-error"/);
  });
});

describe("dates are written dd/mm/yyyy everywhere", () => {
  it("shows a work date as is and an instant as its Cairo day", () => {
    expect(dmy("2026-12-19")).toBe("19/12/2026");
    expect(dmy("2026-12")).toBe("12/2026");
    expect(dmy("2026-12-19T22:30:00.000Z")).toBe("20/12/2026"); // 00:30 in Cairo
  });

  it("isolates the digits, keeps the machine date and prints a dash for no date", () => {
    expect(html(<DateText value="2026-12-19" />)).toContain('<time dateTime="2026-12-19"');
    expect(html(<DateText value="2026-12-19" />)).toMatch(/<bdi dir="ltr" class="[^"]*">19\/12\/2026<\/bdi>/);
    expect(html(<DateText value={null} />)).toContain('<span aria-hidden="true">—</span>');
    expect(text(<DateText value={null} />)).toBe("—مش متحدد"); // the words are for screen readers only
  });

  it("names the day of a plain date without shifting it, and adds the Cairo time of an instant", () => {
    expect(text(<DateText value="2026-12-19" weekday />)).toBe("السبت 19/12/2026");
    expect(text(<DateText value="2026-12-19T22:30:00.000Z" weekday time />, "en")).toMatch(
      /^Sunday 20\/12\/2026 · 00:30$/,
    );
  });
});

describe("money", () => {
  it("puts the figure first in reading order and keeps it with its currency", () => {
    expect(text(<MoneyText value="125000" />)).toBe("125,000.00\u00a0ج.م");
    expect(text(<MoneyText value="125000" currency={false} />)).toBe("125,000.00");
  });

  it("marks a negative with a minus sign as well as colour", () => {
    const h = html(<MoneyText value="-366.67" />);
    expect(h).toContain("text-danger-600");
    expect(h).toContain("-366.67");
    expect(html(<MoneyText value="-366.67" tone="inherit" />)).not.toContain("text-danger-600");
  });

  it("lists sums as terms and values", () => {
    const h = html(
      <SumList>
        <SumRow label="الإجمالي" total>
          5
        </SumRow>
      </SumList>,
    );
    expect(h).toMatch(/<dl[\s\S]*<dt[^>]*>الإجمالي<\/dt><dd[^>]*>5<\/dd>/);
  });
});

describe("stacked tables", () => {
  it("keeps table semantics and carries each column name to the phone layout", () => {
    const h = html(
      <Table stack caption="العملاء">
        <THead>
          <tr>
            <Th>الاسم</Th>
            <Th numeric>الإجمالي</Th>
          </tr>
        </THead>
        <TBody>
          <Tr>
            <Td lead>كريم</Td>
            <Td numeric label="الإجمالي">
              5
            </Td>
          </Tr>
        </TBody>
      </Table>,
    );
    expect(h).toContain("<caption");
    expect(h).toContain("table-stack");
    expect(h.match(/role="row"/g)?.length).toBeGreaterThanOrEqual(1); // display:grid drops the implicit roles
    expect(h.match(/role="cell"/g)).toHaveLength(2);
    expect(h).toContain('data-label="الإجمالي"');
    expect(h).toContain('data-lead="true"');
  });
});

describe("module tabs", () => {
  const items = [
    { href: "/payroll", label: "الكشوف" },
    { href: "/payroll/overtime", label: "الأوفر تايم" },
  ];
  const current = (path: string) => {
    nav.pathname = path;
    return html(<SubNav label="المرتبات" items={items} />).match(/<a href="([^"]+)" aria-current="page"/)?.[1] ?? null;
  };

  it("marks the closest tab, also on a detail page", () => {
    expect(current("/payroll")).toBe("/payroll");
    expect(current("/payroll/cmxuxct1f00x2")).toBe("/payroll");
    expect(current("/payroll/overtime")).toBe("/payroll/overtime");
    expect(current("/payrolls")).toBeNull();
  });
});

describe("empty lists", () => {
  it("tells an empty list from a search without matches", () => {
    nav.params = new URLSearchParams();
    expect(text(<ListEmpty>لسه مفيش عملاء</ListEmpty>)).toBe("لسه مفيش عملاء");
    nav.params = new URLSearchParams({ q: "كريم" });
    const filtered = text(<ListEmpty>لسه مفيش عملاء</ListEmpty>);
    expect(filtered).not.toContain("لسه مفيش عملاء");
    expect(filtered.length).toBeGreaterThan(0);
    nav.params = new URLSearchParams();
  });
});
