import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { DateText } from "@/components/trust/date-text";
import { ExportButton } from "@/components/shells/export-button";
import { EmptyState } from "@/components/trust/empty-state";
import { PageHeader } from "@/components/trust/page-header";
import { Pager, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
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
  record: z.string().max(100).optional().catch(undefined),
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
    listAudit(ctx, {
      action: f.action,
      entityType: f.entity,
      entityId: f.record,
      actorId: f.actor,
      from: f.from,
      to: f.to,
      page: f.page,
    }),
    auditFacets(ctx),
  ]);
  const t = await getTranslations("audit");
  const tRoot = await getTranslations();
  const entityLabel = (e: string) => (tRoot.has(`audit.entities.${e}`) ? tRoot(`audit.entities.${e}`) : e);
  const owner = ctx.role === "OWNER";
  /** A setting is named after its field; a record that has no name shows the start of its id. */
  const recordName = (r: { entityType: string; entityId: string; entityLabel: string | null }) => {
    const key = `settings.keys.${r.entityId.replaceAll(".", "_")}`;
    if (r.entityType === "Setting" && tRoot.has(key)) return tRoot(key);
    return r.entityLabel ?? r.entityId.slice(0, 8);
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <ExportButton
            kind="audit"
            params={{ action: f.action, entity: f.entity, record: f.record, actor: f.actor, from: f.from, to: f.to }}
          />
        }
      />
      <FilterBar>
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
      </FilterBar>
      {f.record ? (
        <p className="mb-3 flex flex-wrap items-center gap-3 text-sm text-ink-700">
          <span>
            {t("oneRecord")}
            {rows[0]?.entityLabel ? <bdi className="ms-1 font-medium text-ink-900">{rows[0].entityLabel}</bdi> : null}
          </span>
          <Link href="/audit" className="tap-area underline underline-offset-4">
            {t("allRecords")}
          </Link>
        </p>
      ) : null}
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("empty")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("at")}</Th>
                <Th>{t("actor")}</Th>
                <Th>{t("action")}</Th>
                <Th>{t("entity")}</Th>
                {owner ? <Th>{t("ip")}</Th> : null}
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.id} className="align-top">
                  <Td className="text-ink-500" label={t("at")}>
                    <DateText value={r.at} time />
                  </Td>
                  <Td className="text-ink-900" label={t("actor")}>
                    {r.actorName ?? t("system")}
                  </Td>
                  <Td lead className="text-ink-900">
                    {tRoot.has(`audit.actions.${auditKey(r.action)}`)
                      ? tRoot(`audit.actions.${auditKey(r.action)}`)
                      : r.action}
                    {owner && (r.before !== undefined || r.after !== undefined) && (r.before || r.after) ? (
                      <details className="mt-1">
                        <summary className="inline-flex cursor-pointer items-center text-xs text-ink-500 underline underline-offset-4 pointer-coarse:min-h-11">
                          {t("details")}
                        </summary>
                        <pre
                          dir="ltr"
                          className="mt-1 max-h-64 overflow-auto rounded-xl bg-ink-100 p-2 text-start text-xs whitespace-pre-wrap"
                        >
                          {JSON.stringify({ before: r.before ?? null, after: r.after ?? null }, null, 2)}
                        </pre>
                      </details>
                    ) : null}
                  </Td>
                  <Td full className="text-ink-500" label={t("entity")}>
                    {entityLabel(r.entityType)} ·{" "}
                    {r.href ? (
                      <Link href={r.href} className="tap-area text-ink-900 underline underline-offset-4">
                        <bdi>{recordName(r)}</bdi>
                      </Link>
                    ) : (
                      <bdi>{recordName(r)}</bdi>
                    )}
                    <Link
                      href={`/audit?entity=${r.entityType}&record=${encodeURIComponent(r.entityId)}`}
                      className="tap-area ms-2 text-xs underline underline-offset-4"
                    >
                      {t("history")}
                    </Link>
                  </Td>
                  {owner ? (
                    <Td className="text-ink-500" label={t("ip")}>
                      {r.ip ? <bdi dir="ltr">{r.ip}</bdi> : "—"}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </TBody>
          </Table>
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
