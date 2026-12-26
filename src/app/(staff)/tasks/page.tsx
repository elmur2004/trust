import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { EmptyState } from "@/components/trust/empty-state";
import { PageHeader } from "@/components/trust/page-header";
import { DateParam } from "@/components/trust/url-filters";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { BulkAssignButton, NewTaskButton, TaskList } from "@/modules/tasks/components/staff-tasks";
import { assignOptions, plannerDay } from "@/modules/tasks/repo";

export const generateMetadata = titleFrom("tasks", "title");

/** Cross-site planner: one day, every active site with its tasks (exception-first: blocked shown with reasons). */
export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("task.view", LIST);
  const t = await getTranslations("tasks");
  const tc = await getTranslations("common");
  const { date } = z.object({ date: z.iso.date().optional() }).parse(await searchParams);
  const day = date ?? todayCairo();
  const sites = await plannerDay(ctx, day);
  const canAssign = can(ctx, "task.assign");
  const options = canAssign ? await Promise.all(sites.map((s) => assignOptions(ctx, s.id))) : [];
  // blocked work first, then sites with open tasks, then the rest
  const order = sites
    .map((s, k) => ({
      s,
      k,
      blocked: s.tasks.filter((x) => x.status === "BLOCKED").length,
      open: s.tasks.filter((x) => x.status !== "DONE" && x.status !== "CANCELLED").length,
    }))
    .sort((a, b) => b.blocked - a.blocked || b.open - a.open || a.k - b.k);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("hint")}
        actions={
          <>
            <DateParam value={day} label={t("date")} prevLabel={tc("prev")} nextLabel={tc("next")} />
            {canAssign && sites.length ? (
              <BulkAssignButton
                workDate={day}
                sites={sites.map((s, k) => ({ id: s.id, name: s.name, assignees: options[k]!.assignees }))}
              />
            ) : null}
          </>
        }
      />
      {sites.length === 0 ? (
        <Card>
          <EmptyState title={t("noSites")} />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {order.map(({ s, k }) => (
            <Card key={s.id} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 basis-32">
                  <Link href={`/projects/${s.id}/tasks`} className="font-medium text-ink-900 hover:underline">
                    {s.name}
                  </Link>
                  <p className="text-xs text-ink-500">
                    <bdi dir="ltr">{s.code}</bdi>
                    {s.engineers.length ? ` · ${s.engineers.map((e) => e.name).join(tc("listSeparator"))}` : ""}
                  </p>
                </div>
                {canAssign ? (
                  <NewTaskButton projectId={s.id} siteName={s.name} workDate={day} options={options[k]!} />
                ) : null}
              </div>
              <TaskList tasks={s.tasks} options={canAssign ? options[k]! : null} today={todayCairo()} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
