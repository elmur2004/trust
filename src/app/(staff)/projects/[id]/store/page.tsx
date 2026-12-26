import { ExportButton } from "@/components/shells/export-button";
import { z } from "zod";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { StoreTab } from "@/modules/inventory/components/store-tab";
import {
  incomingTransfers,
  movementHistory,
  partyOptions,
  purchaseRequests,
  storeRows,
} from "@/modules/inventory/repo";
import { projectFor } from "@/modules/projects/cached";
import { transferTargets } from "@/modules/projects/repo";
import { isEnded } from "@/modules/projects/status";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "projectStore");

const filter = z.object({
  filter: z.enum(["all", "attention", "over", "notReceived", "low"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
  material: z.string().max(64).optional(),
});

export default async function ProjectStorePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("project.view", LIST);
  const { id } = await params;
  const f = filter.parse(await searchParams);
  const p = await projectFor(ctx, id);
  const flags = {
    move: can(ctx, "stock.move", { projectId: id }),
    adjust: can(ctx, "stock.adjust"),
    transfer: can(ctx, "stock.transfer"),
    request: can(ctx, "purchase.request", { projectId: id }),
    approve: can(ctx, "purchase.approve"),
    money: can(ctx, "finance.view"),
  };
  const [all, history, incoming, requests, parties, targets] = await Promise.all([
    storeRows(ctx, id, "all"),
    movementHistory(ctx, id, { page: f.page, materialId: f.material }),
    incomingTransfers(ctx, id),
    purchaseRequests(ctx, id),
    partyOptions(ctx),
    flags.transfer ? transferTargets(ctx, id) : Promise.resolve([]),
  ]);
  // exception-first: open on what needs attention (over plan / low on hand) when there is any
  const effective = f.filter ?? (all.some((r) => r.over || r.low) ? "attention" : "all");
  const rows = all.filter((r) =>
    effective === "attention"
      ? r.over || r.low
      : effective === "over"
        ? r.over
        : effective === "low"
          ? r.low
          : effective === "notReceived"
            ? r.inPlan && r.received === "0.000"
            : true,
  );
  const closed = isEnded(p.status);
  return (
    <>
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <ExportButton kind="store-stock" params={{ projectId: id, filter: effective }} />
        <ExportButton kind="store-movements" params={{ projectId: id, material: f.material }} />
      </div>
      <StoreTab
        projectId={id}
        filter={effective}
        rows={rows}
        totalRows={all.length}
        material={
          f.material ? { id: f.material, name: all.find((r) => r.materialId === f.material)?.name ?? "" } : null
        }
        history={history}
        pageNo={f.page}
        incoming={incoming}
        requests={requests}
        parties={parties}
        targets={targets}
        handedOver={p.status === "HANDED_OVER"}
        can={
          closed
            ? { move: false, adjust: false, transfer: false, request: false, approve: false, money: flags.money }
            : flags
        }
      />
    </>
  );
}
