import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { EmptyState } from "@/components/trust/empty-state";
import { PageHeader } from "@/components/trust/page-header";
import { Pager, SelectFilter } from "@/components/trust/url-filters";
import { Card } from "@/components/ui/skeleton";
import { auditKey } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { AuditDates } from "@/modules/audit/components/audit-dates";
import { AUDIT_PAGE, auditFacets, listAudit } from "@/modules/audit/repo";

export const generateMetadata = titleFrom("audit", "title");

const q = z.object({
  action: z.string().max(60).optional().catch(undefined),
  entity: z.string().max(60).optional().catch(undefined),
  actor: z.string().max(64).optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("audit.view");
  const f = q.parse(await searchParams);
  const [{ rows, total }, facets] = await Promise.all([
    listAudit(ctx, { action: f.action, entityType: f.entity, actorId: f.actor, from: f.from, to: f.to, page: f.page }),
    auditFacets(ctx),
  ]);
  const t = await getTranslations("audit");
  const tRoot = await getTranslations();
  const dt = new Intl.DateTimeFormat(ctx.locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });
  const entityLabel = (e: string) => (tRoot.has(`audit.entities.${e}`) ? tRoot(`audit.entities.${e}`) : e);
  const owner = ctx.role === "OWNER";

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SelectFilter
          param="action"
          label={t("action")}
          allLabel={t("all")}
          options={facets.actions.map((a) => ({
            value: a,
            label: tRoot.has(`audit.groups.${a}`) ? tRoot(`audit.groups.${a}`) : a,
          }))}
        />
        <SelectFilter
          param="entity"
          label={t("entity")}
          allLabel={t("all")}
          options={facets.entities.map((e) => ({ value: e, label: entityLabel(e) }))}
        />
        <SelectFilter
          param="actor"
          label={t("actor")}
          allLabel={t("all")}
          options={facets.actors.map((a) => ({ value: a.id, label: a.name }))}
        />
        <AuditDates from={f.from ?? ""} to={f.to ?? ""} />
      </div>
      <Card className="overflow-hidden p-0 md:p-0">
        {rows.length === 0 ? (
          <EmptyState
            title={t("empty")}
            action={
              Object.values(f).some(Boolean) ? (
                <Link href="/audit" className="text-sm text-ink-700 underline underline-offset-4">
                  {t("clear")}
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("title")}</caption>
              <thead className="bg-ink-100 text-ink-500">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t("at")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("actor")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("action")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("entity")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-surface-2">
                    <td className="px-4 py-3 whitespace-nowrap text-ink-500 tabular">{dt.format(new Date(r.at))}</td>
                    <td className="px-4 py-3 text-ink-900">{r.actorName ?? t("system")}</td>
                    <td className="px-4 py-3">
                      {tRoot.has(`audit.actions.${auditKey(r.action)}`)
                        ? tRoot(`audit.actions.${auditKey(r.action)}`)
                        : r.action}
                      {owner && (r.before !== undefined || r.after !== undefined) && (r.before || r.after) ? (
                        <details className="mt-1">
                          <summary className="min-h-11 cursor-pointer text-xs text-ink-500">{t("details")}</summary>
                          <pre
                            dir="ltr"
                            className="mt-1 max-h-64 overflow-auto rounded-xl bg-ink-100 p-2 text-start text-xs whitespace-pre-wrap"
                          >
                            {JSON.stringify({ before: r.before ?? null, after: r.after ?? null }, null, 2)}
                          </pre>
                        </details>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-ink-500">
                      {entityLabel(r.entityType)} · <bdi dir="ltr">{r.entityLabel ?? r.entityId.slice(0, 8)}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="mt-4">
        <Pager
          page={f.page ?? 1}
          total={total}
          pageSize={AUDIT_PAGE}
          labels={{ prev: t("prev"), next: t("next"), of: t("of") }}
        />
      </div>
    </>
  );
}
