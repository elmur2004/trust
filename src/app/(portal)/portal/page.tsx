import { Building2 } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { ClientDocuments } from "@/modules/portal/components/client-documents";
import { listMyProjects } from "@/modules/portal/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "myProjects");

export default async function PortalHome() {
  const ctx = await requirePortalCtx();
  const t = await getTranslations();
  const projects = await listMyProjects(ctx);
  if (projects.length === 1) redirect(`/portal/${projects[0]!.id}`);

  return (
    <div className="space-y-6">
      <section className="rounded-card p-6 text-ink-950 bg-gold-gradient md:p-8">
        <p className="text-sm text-ink-900">{t("portal.home.title")}</p>
        <h1 className="mt-1 font-display text-2xl text-ink-950">
          {t("portal.home.welcome", { name: ctx.name ?? "" })}
        </h1>
      </section>

      {projects.length === 0 ? (
        <Card>
          <EmptyState title={t("portal.home.noProjects")} />
        </Card>
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {projects.map((p) => (
            <li key={p.id} className="min-w-0">
              <Link
                href={`/portal/${p.id}`}
                className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500"
              >
                <Card className="flex min-w-0 items-center gap-4" data-testid={`portal-project-${p.code}`}>
                  <span className="grid size-12 shrink-0 place-items-center rounded-panel bg-ink-950 text-cream">
                    <Building2 className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-lg text-ink-900">{p.name}</p>
                    <p className="text-xs text-ink-500">
                      <bdi>{p.code}</bdi>
                    </p>
                  </div>
                  <StatusChip tone={p.status === "ACTIVE" ? "success" : "gold"} className="shrink-0">
                    {t(`projectStatus.${p.status}`)}
                  </StatusChip>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ClientDocuments ctx={ctx} />
    </div>
  );
}
