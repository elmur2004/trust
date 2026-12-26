/** Project screens as a person sees them (Arabic): the location picker and the contractor work tables. */
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import { ContractorWorkTables } from "../components/contractor-work";
import { GeofencePicker } from "../components/geofence-picker";

vi.mock("next/dynamic", () => ({ default: () => () => <div data-map /> }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );

describe("project screens", () => {
  it("the picker has a search box, a slider in step with the radius and typed coordinates", () => {
    const html = render(<GeofencePicker value={{ lat: "30.05", lng: "31.4", radiusM: "150" }} onChange={() => {}} />);
    expect(html).toContain("دوّر على المكان");
    expect(html).toMatch(/type="range"[^>]*value="150"/);
    expect(html).toMatch(/type="number"[^>]*value="150"/);
    expect(html).toContain("استخدم مكاني الحالي");
    expect(html).toContain('value="30.05"');
  });

  it("shows the value of work and the difference only when it was computed", () => {
    const work = {
      contractor: { id: "c1", name: "مقاول المباني", phone: null },
      rate: "85.0000",
      perUnit: true,
      rows: [
        {
          id: "r1",
          workDate: "2026-11-02",
          label: "مباني طوب",
          qty: "10.000",
          unit: "م²",
          workers: 3,
          report: { id: "rep1", author: "م. شيماء" },
        },
      ],
      lines: [{ key: "l1", label: "مباني طوب", unit: "م²", qty: "10.000", value: "850.00" }],
      value: "850.00",
      paid: "500.00",
      difference: "350.00",
    };
    const html = render(<ContractorWorkTables work={[work]} />);
    expect(html).toContain("قيمة الشغل ناقص المدفوع");
    expect(html).toContain('href="/reports/rep1"');
    const plain = render(
      <ContractorWorkTables
        work={[{ ...work, rate: null, perUnit: false, value: null, paid: null, difference: null }]}
      />,
    );
    expect(plain).not.toContain("قيمة الشغل");
    expect(render(<ContractorWorkTables work={[]} />)).toContain("لسه مفيش شغل متسجل");
  });
});
