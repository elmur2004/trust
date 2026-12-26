/** Second-review fixes on the office screens: bulk actions, the tasks of a stopped site, and Latin digits. */
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import { onScreen } from "@/modules/media/selection";
import type { TaskRow } from "@/modules/tasks/repo";
import { TaskList, TemplatesPanel } from "@/modules/tasks/components/staff-tasks";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/modules/tasks/actions", () => ({}));

const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );

describe("bulk actions", () => {
  it("take only what was picked and is still on screen", () => {
    expect(onScreen(["a", "b", "c"], ["c", "d", "a"])).toEqual(["a", "c"]);
    expect(onScreen(["a"], [])).toEqual([]);
  });
});

describe("the tasks of a site that is not running", () => {
  const task = {
    id: "t",
    projectId: "p",
    title: "محارة",
    status: "TODO",
    priority: 2,
    workDate: "2026-01-01",
    assignee: { id: "u", name: "كريم" },
    checklist: [],
    locked: false,
    movedTo: null,
    photos: 0,
  } as unknown as TaskRow;

  it("offers cancel, and no edit or move", () => {
    const out = html(<TaskList tasks={[task]} options={null} canCancel today="2026-01-02" />);
    expect(out).toContain("إلغاء التاسك: محارة");
    expect(out).not.toContain("تعديل التاسك: محارة");
    expect(out).not.toContain("رحّلها لبكرة");
  });

  it("offers stopping an active template, never adding, editing or resuming", () => {
    const template = (isActive: boolean) => ({
      id: String(isActive),
      title: "تنظيف",
      recurrence: "DAILY",
      assignee: null,
      startsOn: "2026-01-01",
      endsOn: null,
      checklist: [],
      nextRun: "2026-01-03",
      priority: 2,
      isActive,
    });
    const out = html(
      <TemplatesPanel
        projectId="p"
        templates={[template(true), template(false)] as never}
        assignees={[]}
        canAssign={false}
        canStop
        running={false}
        today="2026-01-02"
      />,
    );
    expect(out.match(/<button/g)).toHaveLength(1);
    expect(out).toContain("إيقاف");
    expect(out).not.toContain("الجاية يوم");
  });
});

describe("Arabic copy of the tasks, reports, chat and gallery screens", () => {
  it("uses Latin digits", () => {
    const text = JSON.stringify([ar.tasks, ar.reports, ar.chat, ar.gallery]);
    expect(text.match(/[٠-٩]+/g)).toBeNull();
  });
});
