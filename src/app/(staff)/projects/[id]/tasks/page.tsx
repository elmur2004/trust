import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatQty } from "@/lib/money";
import { addDays, todayCairo } from "@/lib/time";
import { projectFor } from "@/modules/projects/cached";
import { NewTaskButton, TaskList, TemplatesPanel } from "@/modules/tasks/components/staff-tasks";
import { lineProgress } from "@/modules/tasks/progress";
import { assignOptions, projectTasks, projectTemplates } from "@/modules/tasks/repo";
import { takesTasks } from "@/modules/tasks/rules";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "projectTasks");

export default async function ProjectTasksPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("task.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const t = await getTranslations("tasks");
  const today = todayCairo();
  const manages = can(ctx, "task.assign");
  // a site that is not running takes no new or changed tasks; cancelling and stopping stay
  const running = takesTasks(p.status);
  const canAssign = manages && running;
  const [tasks, templates, options, lines] = await Promise.all([
    projectTasks(ctx, p.id, addDays(today, -6)),
    projectTemplates(ctx, p.id),
    canAssign ? assignOptions(ctx, p.id) : Promise.resolve(null),
    lineProgress(ctx, p.id),
  ]);
  // what is planned ahead has its own group, nearest day first
  const upcoming = tasks.filter((x) => x.workDate > today).reverse();
  const recent = tasks.filter((x) => x.workDate <= today);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg text-ink-900">{t("openProjectTasks")}</h2>
              <p className="text-sm text-ink-500">{t("range")}</p>
              {manages && !running ? <p className="text-sm text-warning-700">{t("notRunning")}</p> : null}
            </div>
            {options ? <NewTaskButton projectId={p.id} siteName={p.name} workDate={today} options={options} /> : null}
          </div>
          {upcoming.length ? (
            <section aria-labelledby="tasks-upcoming">
              <h3 id="tasks-upcoming" className="text-sm font-medium text-ink-700">
                {t("upcoming")}
              </h3>
              <TaskList tasks={upcoming} options={options} canCancel={manages} today={today} showDate />
            </section>
          ) : null}
          <TaskList tasks={recent} options={options} canCancel={manages} today={today} showDate />
        </Card>
        {lines.length ? (
          <Card className="space-y-2">
            <h2 className="font-display text-lg text-ink-900">{t("progressTitle")}</h2>
            <p className="text-sm text-ink-500">{t("progressHint")}</p>
            <ul className="divide-y divide-ink-100">
              {lines.map((l) => (
                <li key={l.id} className="space-y-1 py-2">
                  <div className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0 flex-1 text-ink-900">
                      {l.description}
                      <span className="ms-2 text-xs whitespace-nowrap text-ink-500">
                        <bdi dir="ltr">{formatQty(l.qty)}</bdi> {l.unit}
                      </span>
                    </span>
                    {l.progress !== null ? (
                      <bdi dir="ltr" className="text-ink-900 tabular">
                        {l.progress}%
                      </bdi>
                    ) : null}
                  </div>
                  {l.progress !== null ? (
                    <progress
                      className="h-1.5 w-full accent-ink-950"
                      max={100}
                      value={Number(l.progress)}
                      aria-label={l.description}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
      <Card>
        <TemplatesPanel
          projectId={p.id}
          canAssign={canAssign}
          canStop={manages}
          running={running}
          today={today}
          assignees={options?.assignees ?? []}
          templates={templates}
        />
      </Card>
    </div>
  );
}
