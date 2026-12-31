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
      heldPct: null,
      held: null,
      paid: "500.00",
      difference: "350.00",
    };
    const html = render(<ContractorWorkTables work={[work]} />);
    expect(html).toContain("قيمة الشغل ناقص المدفوع");
    expect(html).toContain('href="/reports/rep1"');
    const held = { ...work, heldPct: "10", held: "85.00", difference: "265.00" };
    const text = render(<ContractorWorkTables work={[held]} />);
    expect(text).toContain("خصم 10% لحين التسليم");
    expect(text).toContain("المستحق دلوقتي");
    expect(text).not.toContain("المحجوز بقى مستحق");
    // 850 of work with 85 held: 900 paid is 135 over what is due, and 50 over what the work is worth
    const over = render(<ContractorWorkTables work={[{ ...held, paid: "900.00", difference: "-135.00" }]} />);
    expect(over).toContain("مدفوع زيادة عن المستحق دلوقتي");
    expect(over).toContain("135");
    expect(over).not.toContain("-135");
    const released = { ...held, held: "0.00", difference: "350.00" };
    expect(render(<ContractorWorkTables work={[released]} />)).toContain("المحجوز بقى مستحق");
    for (const w of [released, work]) {
      const past = render(<ContractorWorkTables work={[{ ...w, paid: "900.00", difference: "-50.00" }]} />);
      expect(past).toContain("مدفوع زيادة عن قيمة الشغل");
    }
    const plain = render(
      <ContractorWorkTables
        work={[{ ...work, rate: null, perUnit: false, value: null, paid: null, difference: null }]}
      />,
    );
    expect(plain).not.toContain("قيمة الشغل");
    expect(render(<ContractorWorkTables work={[]} />)).toContain("لسه مفيش شغل متسجل");
  });
});
