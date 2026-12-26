/** The board and inbox pieces as a person reads them (Arabic). */
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StockBySiteChart } from "@/components/trust/charts/stock-by-site";
import ar from "@/i18n/messages/ar.json";
import { ApprovalsInbox } from "@/modules/approvals/components/inbox";
import type { InboxItem } from "@/modules/approvals/repo";
import { MorningChip } from "../components/morning-chip";
import { PipelineCard } from "../components/pipeline-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/modules/approvals/actions", () => ({ decideAction: vi.fn() }));

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );

const item: InboxItem = {
  id: "a1",
  subjectType: "STOCK_VARIANCE",
  summary: "زيادة أسمنت",
  requestedBy: "م. كريم",
  createdAt: "2026-12-20T09:00:00.000Z",
  waitingHours: 72,
  projectName: "فيلا الشروق",
  href: "/projects/p1/store",
  amount: "200.00",
  canReturn: false,
  photoId: "m1",
  photoIds: ["m1", "m2"],
  noPhotoReason: null,
};

describe("boards and inbox", () => {
  it("the morning chip tells the four states apart", () => {
    const text = (["RUNNING", "MATERIALS_ON_THE_WAY", "NO_WORK_TODAY", null] as const).map((s) =>
      render(<MorningChip status={s} />).replace(/<[^>]+>/g, ""),
    );
    expect(text).toEqual(["شغال", "الخامات في الطريق", "مفيش شغل", "لسه مبعتش"]);
  });

  it("an approval says how long it waited, what each decision does, and shows the photos", () => {
    const html = render(<ApprovalsInbox items={[item]} />);
    expect(html).toContain("مستني من ٣ أيام".replace("٣", "3"));
    expect(html).toContain("فيلا الشروق");
    expect(html).toContain("الكمية تدخل رصيد المخزن");
    expect(html).toContain("الكمية متدخلش الرصيد");
    expect(html).not.toContain("لو رجّعته"); // a variance cannot be returned
    expect(html.match(/<img/g)).toHaveLength(2);
  });

  it("charts say so when empty, and each pipeline count opens its list", () => {
    expect(render(<StockBySiteChart sites={[]} />)).toContain("مفيش مواقع ليها خطة خامات");
    const html = render(
      <PipelineCard stages={[{ stage: "VISIT", now: 4, thisMonth: 2, lastMonth: 1, conversion: 50 }]} />,
    );
    expect(html).toContain('href="/clients?stage=VISIT&amp;view=table"');
  });
});
