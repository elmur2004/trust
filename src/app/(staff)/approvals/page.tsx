import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/trust/page-header";
import { Pager, SelectFilter } from "@/components/trust/url-filters";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ApprovalsInbox } from "@/modules/approvals/components/inbox";
import { OtherQueueList, type OtherList } from "@/modules/approvals/components/queues";
import { InboxTabs } from "@/modules/approvals/components/tabs";
import {
  changeOrdersWaiting,
  devicesWaiting,
  INBOX_PAGE,
  inboxCounts,
  inboxSites,
  inboxTypes,
  listInbox,
  otherCounts,
  suggestedPhotos,
  type OtherQueue,
} from "@/modules/approvals/repo";
import { LinkRow } from "@/modules/dashboards/components/link-row";
import { waitingWork } from "@/modules/dashboards/waiting";

export const generateMetadata = titleFrom("approvals", "title");

/** Kinds with no tab here: they are lists and decisions of their own screens. */
const ELSEWHERE = new Set(["reports", "custody", "exceptions", "overtime", "visits"]);

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("approvals.view");
  const t = await getTranslations("approvals");
  const td = await getTranslations("dashboard");
  const tc = await getTranslations("common");
  const q = z
    .object({
      type: z.string().max(40).optional().catch(undefined),
      project: z.string().max(64).optional().catch(undefined),
      page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
    })
    .parse(await searchParams);
  const projectId = q.project || undefined;
  const [counts, others, sites, waiting] = await Promise.all([
    inboxCounts(ctx, { projectId }),
    otherCounts(ctx, { projectId }),
    inboxSites(ctx),
    waitingWork(ctx),
  ]);
  const types = inboxTypes(ctx);
  const other = (Object.keys(others) as OtherQueue[]).find((k) => k === q.type);
  const type = types.find((k) => k === q.type);
  const total = types.reduce((n, k) => n + (counts[k] ?? 0), 0);
  const tabs = [
    { key: "", label: t("all"), count: total },
    ...types.map((k) => ({ key: k as string, label: t(`types.${k}`), count: counts[k] ?? 0 })),
    ...(Object.entries(others) as [OtherQueue, number][]).map(([k, n]) => ({
      key: k as string,
      label: t(`types.${k}`),
      count: n,
    })),
  ];
  const list: OtherList | null =
    other === "MEDIA_PUBLISH"
      ? { kind: other, rows: await suggestedPhotos(ctx, { projectId }) }
      : other === "CHANGE_ORDER"
        ? { kind: other, rows: await changeOrdersWaiting(ctx, { projectId }) }
        : other === "DEVICE"
          ? { kind: other, rows: await devicesWaiting(ctx) }
          : null;
  const items = list ? [] : await listInbox(ctx, { type, projectId, page: q.page });
  const elsewhere = waiting.filter((w) => ELSEWHERE.has(w.key));
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle", { n: total })} />
      <InboxTabs
        label={t("tabs")}
        tabs={tabs}
        current={other ?? type ?? ""}
        projectId={other === "DEVICE" ? undefined : projectId}
      />
      {(sites.length > 1 || projectId) && other !== "DEVICE" ? (
        <div className="mb-4">
          <SelectFilter
            param="project"
            label={t("site")}
            allLabel={t("allSites")}
            options={sites.map((s) => ({ value: s.id, label: s.name }))}
          />
        </div>
      ) : null}
      {list ? (
        <OtherQueueList list={list} />
      ) : (
        <>
          <ApprovalsInbox items={items} />
          <Pager
            page={q.page}
            total={type ? (counts[type] ?? 0) : total}
            pageSize={INBOX_PAGE}
            labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
          />
        </>
      )}
      {elsewhere.length ? (
        <Card className="mt-6">
          <h2 className="font-display text-base text-ink-900">{t("otherQueues")}</h2>
          <ul className="-mx-3 mt-2 divide-y divide-ink-100">
            {elsewhere.map((w) => (
              <li key={w.key}>
                <LinkRow href={w.href} label={td(`waiting.${w.key}`)} figure={w.count} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
