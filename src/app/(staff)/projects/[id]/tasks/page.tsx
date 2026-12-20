import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { addDays, todayCairo } from "@/lib/time";
import { projectFor } from "@/modules/projects/cached";
import { NewTaskButton, TaskList, TemplatesPanel } from "@/modules/tasks/components/staff-tasks";
import { assignOptions, projectTasks, projectTemplates } from "@/modules/tasks/repo";

const day = (d: Date) => d.toISOString().slice(0, 10);

export default async function ProjectTasksPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("task.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const t = await getTranslations("tasks");
  const today = todayCairo();
  const canAssign = can(ctx, "task.assign");
  const [tasks, templates, options] = await Promise.all([
    projectTasks(ctx, p.id, addDays(today, -6), addDays(today, 1)),
    projectTemplates(ctx, p.id),
    canAssign ? assignOptions(ctx, p.id) : Promise.resolve(null),
  ]);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="space-y-2 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg text-ink-900">{t("openProjectTasks")}</h2>
            <p className="text-sm text-ink-500">{t("range")}</p>
          </div>
          {options ? <NewTaskButton projectId={p.id} siteName={p.name} workDate={today} options={options} /> : null}
        </div>
        <TaskList tasks={tasks} canAssign={canAssign} showDate />
      </Card>
      <Card>
        <TemplatesPanel
          projectId={p.id}
          canAssign={canAssign}
          today={today}
          assignees={options?.assignees ?? []}
          templates={templates.map((x) => ({
            id: x.id,
            title: x.title,
            recurrence: x.recurrence,
            startsOn: day(x.startsOn),
            endsOn: x.endsOn ? day(x.endsOn) : null,
            isActive: x.isActive,
            assignee: x.assignee?.name ?? null,
          }))}
        />
      </Card>
    </div>
  );
}
