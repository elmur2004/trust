/** /inventory: the site stores and what moves between them, across sites, for the owner, manager and storekeeper. */
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager } from "@/components/trust/url-filters";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import type { Role } from "@/lib/auth/permissions";
import { formatQty } from "@/lib/money";
import { cn } from "@/lib/utils";
import { isEnded } from "@/modules/projects/status";
import { INVENTORY_TABS, siteStoreHref, type InventoryTab, type SiteTab } from "../links";
import type { inventoryCounts, inventoryRequests, inventoryTransfers, inventoryVariances } from "../overview";
import type { inventoryOverview } from "../repo";
import { ProofThumbs } from "./proof-thumbs";

type Rows<F extends (...a: never[]) => Promise<{ rows: unknown[] }>> = Awaited<ReturnType<F>>["rows"];
type Counts = Awaited<ReturnType<typeof inventoryCounts>>;
type Project = Awaited<ReturnType<typeof inventoryOverview>>[number]["project"];
type List =
  | { tab: "stores"; rows: Awaited<ReturnType<typeof inventoryOverview>> }
  | { tab: "requests"; total: number; rows: Rows<typeof inventoryRequests> }
  | { tab: "transfers"; total: number; rows: Rows<typeof inventoryTransfers> }
  | { tab: "variances"; total: number; rows: Rows<typeof inventoryVariances> };

export interface OverviewProps {
  role: Role;
  counts: Counts & { stores: { all: number; waiting: number } };
  status: string;
  page: number;
  pageSize: number;
  list: List;
}

const TONE = {
  waiting: "warning",
  returned: "danger",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "neutral",
  PENDING_APPROVAL: "warning",
  POSTED: "success",
} as const;

const VARIANCE_LABEL = {
  PENDING: "waiting",
  APPROVED: "approved",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
} as const;

const href = (tab: InventoryTab, status?: string) => `/inventory?tab=${tab}${status ? `&status=${status}` : ""}`;

export function InventoryOverview(props: OverviewProps) {
  const { counts, status, list } = props;
  const t = useTranslations("inventory");
  const tc = useTranslations("common");
  const chips: Record<string, number> = counts[list.tab];
  const empty = {
    stores: t("empty"),
    requests: t("emptyRequests"),
    transfers: t("emptyTransfers"),
    variances: t("emptyVariances"),
  }[list.tab];
  return (
    <>
      <nav
        aria-label={t("tabs.label")}
        className="mb-4 no-scrollbar flex gap-1 overflow-x-auto border-b border-ink-200"
      >
        {INVENTORY_TABS.map((tab) => (
          <Link
            key={tab}
            href={href(tab)}
            aria-current={tab === list.tab ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-11 items-center gap-2 border-b-2 px-3 text-sm whitespace-nowrap",
              tab === list.tab
                ? "border-ink-950 font-medium text-ink-900"
                : "border-transparent text-ink-500 hover:text-ink-900",
            )}
          >
            {t(`tabs.${tab}`)}
            <span className="rounded-full bg-ink-100 px-2 text-xs text-ink-700 tabular">
              {tab === "stores" ? counts.stores.all : counts[tab].waiting}
            </span>
          </Link>
        ))}
      </nav>
      <nav aria-label={t("filter")} className="mb-4 flex flex-wrap gap-1">
        {Object.entries(chips).map(([s, n]) => (
          <Link
            key={s}
            href={href(list.tab, s)}
            aria-current={s === status ? "true" : undefined}
            className="inline-flex min-h-9 items-center gap-2 rounded-full border border-ink-200 px-3 text-sm text-ink-700 aria-[current=true]:border-ink-950 aria-[current=true]:bg-ink-950 aria-[current=true]:text-cream pointer-coarse:min-h-11"
          >
            {t(`states.${s}`)}
            <span className="tabular">{n}</span>
          </Link>
        ))}
      </nav>
      <Card className="overflow-clip p-0 md:p-0">
        {list.rows.length === 0 ? (
          status === "all" ? (
            <EmptyState title={empty} />
          ) : (
            <EmptyState
              title={t("noMatch")}
              action={
                <Link href={href(list.tab, "all")} className={buttonVariants({ variant: "secondary" })}>
                  {t("showAll")}
                </Link>
              }
            />
          )
        ) : list.tab === "stores" ? (
          <Stores role={props.role} rows={list.rows} />
        ) : list.tab === "requests" ? (
          <Requests role={props.role} rows={list.rows} />
        ) : list.tab === "transfers" ? (
          <Transfers role={props.role} rows={list.rows} />
        ) : (
          <Variances role={props.role} rows={list.rows} />
        )}
        {list.tab !== "stores" ? (
          <Pager
            total={list.total}
            pageSize={props.pageSize}
            page={props.page}
            labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
          />
        ) : null}
      </Card>
    </>
  );
}

/** The project's name as the link to its store. A storekeeper's field store has no page for an ended project. */
function SiteLink({
  role,
  project,
  tab,
  children,
}: {
  role: Role;
  project: Project;
  tab: SiteTab;
  children: React.ReactNode;
}) {
  if (role === "STOREKEEPER" && isEnded(project.status))
    return <span className="font-medium text-ink-900">{children}</span>;
  return <RowLink href={siteStoreHref(role, project.id, tab)}>{children}</RowLink>;
}

const Code = ({ children }: { children: string }) => (
  <span className="block text-xs text-ink-500">
    <bdi dir="ltr">{children}</bdi>
  </span>
);

function Stores({ role, rows }: { role: Role; rows: Extract<List, { tab: "stores" }>["rows"] }) {
  const t = useTranslations("inventory");
  const ts = useTranslations("projectStatus");
  const waiting = (n: number, tab: InventoryTab) =>
    n ? (
      <Link href={href(tab, "waiting")} className="tap-area relative z-10 underline">
        {n}
      </Link>
    ) : (
      0
    );
  return (
    <Table stack caption={t("tabs.stores")}>
      <THead>
        <tr>
          <Th>{t("store")}</Th>
          <Th>{t("project")}</Th>
          <Th numeric>{t("materials")}</Th>
          <Th numeric>{t("pendingVariances")}</Th>
          <Th numeric>{t("pendingTransfers")}</Th>
        </tr>
      </THead>
      <TBody>
        {rows.map((s) => (
          <Tr key={s.storeId}>
            <Td lead>
              <SiteLink role={role} project={s.project} tab="store">
                {s.name}
              </SiteLink>
            </Td>
            <Td full label={t("project")}>
              {s.project.name}
              <span className="block text-xs text-ink-500">
                <bdi dir="ltr">{s.project.code}</bdi> · {ts(s.project.status)}
              </span>
            </Td>
            <Td numeric label={t("materials")}>
              {s.materials}
            </Td>
            <Td numeric className={s.pendingVariances ? "text-warning-700" : undefined} label={t("pendingVariances")}>
              {waiting(s.pendingVariances, "variances")}
            </Td>
            <Td numeric className={s.pendingTransfers ? "text-warning-700" : undefined} label={t("pendingTransfers")}>
              {waiting(s.pendingTransfers, "transfers")}
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

function Requests({ role, rows }: { role: Role; rows: Extract<List, { tab: "requests" }>["rows"] }) {
  const t = useTranslations("inventory");
  const ts = useTranslations("stock");
  return (
    <Table stack caption={t("tabs.requests")}>
      <THead>
        <tr>
          <Th>{t("project")}</Th>
          <Th>{t("lines")}</Th>
          <Th>{t("requestedBy")}</Th>
          <Th>{t("date")}</Th>
          <Th>{t("status")}</Th>
        </tr>
      </THead>
      <TBody>
        {rows.map((r) => (
          <Tr key={r.id}>
            <Td lead>
              <SiteLink role={role} project={r.project} tab="requests">
                {r.project.name}
              </SiteLink>
              <Code>{r.project.code}</Code>
            </Td>
            <Td full label={t("lines")}>
              <ul>
                {r.lines.map((l, i) => (
                  <li key={i}>
                    {l.material} · <QtyText value={l.qty} unit={l.unit} />
                    {l.overPlan ? <span className="ms-2 text-xs text-warning-700">{ts("overPlanLine")}</span> : null}
                  </li>
                ))}
              </ul>
            </Td>
            <Td label={t("requestedBy")}>{r.by}</Td>
            <Td label={t("date")}>
              <DateText value={r.createdAt} />
              {r.neededBy ? (
                <span className="block text-xs text-ink-500">
                  {ts("neededBy")}: <DateText value={r.neededBy} />
                </span>
              ) : null}
            </Td>
            <Td label={t("status")}>
              <StatusChip tone={TONE[r.state]}>{t(`states.${r.state}`)}</StatusChip>
              {r.decisionNote ? (
                <span className="mt-1 block text-xs text-ink-700">{ts("managerNote", { note: r.decisionNote })}</span>
              ) : null}
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

function Transfers({ role, rows }: { role: Role; rows: Extract<List, { tab: "transfers" }>["rows"] }) {
  const t = useTranslations("inventory");
  const ts = useTranslations("stock");
  return (
    <Table stack caption={t("tabs.transfers")}>
      <THead>
        <tr>
          <Th>{ts("material")}</Th>
          <Th numeric>{ts("qty")}</Th>
          <Th>{t("from")}</Th>
          <Th>{t("to")}</Th>
          <Th>{t("date")}</Th>
          <Th>{t("status")}</Th>
        </tr>
      </THead>
      <TBody>
        {rows.map((r) => (
          <Tr key={r.id}>
            <Td lead>
              <SiteLink role={role} project={r.to} tab={r.status === "PENDING_APPROVAL" ? "incoming" : "movements"}>
                {r.material}
              </SiteLink>
            </Td>
            <Td numeric label={ts("qty")}>
              <QtyText value={r.qty} unit={r.unit} />
            </Td>
            <Td label={t("from")}>
              {r.from.name}
              <Code>{r.from.code}</Code>
            </Td>
            <Td label={t("to")}>
              {r.to.name}
              <Code>{r.to.code}</Code>
            </Td>
            <Td label={t("date")}>
              <DateText value={r.occurredAt} />
            </Td>
            <Td label={t("status")}>
              <StatusChip tone={TONE[r.status]}>
                {r.status === "PENDING_APPROVAL"
                  ? t(r.held ? "waitingApproval" : "waitingSite")
                  : t(r.status === "POSTED" ? "states.received" : "states.rejected")}
              </StatusChip>
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

function Variances({ role, rows }: { role: Role; rows: Extract<List, { tab: "variances" }>["rows"] }) {
  const t = useTranslations("inventory");
  const ts = useTranslations("stock");
  const ta = useTranslations("nav");
  const money = role !== "STOREKEEPER";
  return (
    <Table stack caption={t("tabs.variances")}>
      <THead>
        <tr>
          <Th>{ts("material")}</Th>
          <Th>{t("project")}</Th>
          <Th numeric>{t("over")}</Th>
          {money ? <Th numeric>{t("overCost")}</Th> : null}
          <Th>{t("why")}</Th>
          <Th>{t("status")}</Th>
        </tr>
      </THead>
      <TBody>
        {rows.map((v) => (
          <Tr key={v.id}>
            <Td lead>
              <SiteLink role={role} project={v.project} tab="movements">
                {v.material}
              </SiteLink>
              <span className="block text-xs text-ink-500">
                {ts(`types.${v.type}`)} <QtyText value={v.qty} unit={v.unit} /> · <DateText value={v.occurredAt} />
              </span>
            </Td>
            <Td label={t("project")}>
              {v.project.name}
              <Code>{v.project.code}</Code>
            </Td>
            <Td numeric className="text-danger-600" label={t("over")}>
              {formatQty(v.overQty)} {v.baseUnit}
            </Td>
            {money ? (
              <Td numeric label={t("overCost")}>
                {v.overCost ? <MoneyText value={v.overCost} /> : "—"}
              </Td>
            ) : null}
            <Td full label={t("why")}>
              {v.reason}
              {v.movementReason ? <span className="block text-xs text-ink-500">{v.movementReason}</span> : null}
              <ProofThumbs photoIds={v.photoIds} signatureId={v.signatureId} name={v.material} />
            </Td>
            <Td label={t("status")}>
              <StatusChip tone={TONE[v.status]}>{t(`states.${VARIANCE_LABEL[v.status]}`)}</StatusChip>
              {v.decisionNote ? (
                <span className="mt-1 block text-xs text-ink-700">{ts("managerNote", { note: v.decisionNote })}</span>
              ) : null}
              {v.status === "PENDING" && money ? (
                <Link href="/approvals" className="tap-area relative z-10 mt-1 block text-xs underline">
                  {ta("approvals")}
                </Link>
              ) : null}
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}
