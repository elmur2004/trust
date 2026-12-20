import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SubNav } from "@/components/trust/sub-nav";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { projectFor } from "@/modules/projects/cached";
import { ProjectStatusChip } from "@/modules/projects/components/status";

export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const ctx = await requirePermission("project.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const t = await getTranslations("projects");
  const base = `/projects/${p.id}`;
  const money = can(ctx, "finance.view");
  const items = [
    { href: base, label: t("tabs.overview") },
    ...(money ? [{ href: `${base}/change-orders`, label: t("tabs.changeOrders") }] : []),
    { href: `${base}/store`, label: t("tabs.store") },
    ...(can(ctx, "task.view", { projectId: p.id }) ? [{ href: `${base}/tasks`, label: t("tabs.tasks") }] : []),
    ...(can(ctx, "report.view", { projectId: p.id }) ? [{ href: `${base}/reports`, label: t("tabs.reports") }] : []),
    { href: `${base}/photos`, label: t("tabs.photos") },
    ...(can(ctx, "chat.internal", { projectId: p.id }) || can(ctx, "chat.client", { projectId: p.id })
      ? [{ href: `${base}/chat`, label: t("tabs.chat") }]
      : []),
    ...(money ? [{ href: `${base}/finance`, label: t("tabs.finance") }] : []),
    { href: `${base}/team`, label: t("tabs.team") },
    { href: `${base}/contractors`, label: t("tabs.contractors") },
  ];
  return (
    <>
      <header className="mb-4">
        <p className="text-sm text-ink-500">
          <Link href="/projects" className="tap-area hover:underline">
            {t("title")}
          </Link>
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl text-ink-900">{p.name}</h1>
          <ProjectStatusChip status={p.status} />
        </div>
        <p className="mt-1 text-sm text-ink-500">
          <bdi dir="ltr">{p.code}</bdi> ·{" "}
          {can(ctx, "client.view") ? (
            <Link href={`/clients/${p.client.id}`} className="tap-area hover:underline">
              {p.client.name}
            </Link>
          ) : (
            p.client.name
          )}
          {p.region ? ` · ${p.region.nameAr}` : ""}
        </p>
      </header>
      <SubNav label={t("tabs.label")} items={items} />
      {children}
    </>
  );
}
