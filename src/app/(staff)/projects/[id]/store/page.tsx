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
  const closed = p.status === "CLOSED";
  return (
    <StoreTab
      projectId={id}
      filter={effective}
      rows={rows}
      totalRows={all.length}
      history={history}
      pageNo={f.page}
      incoming={incoming}
      requests={requests}
      parties={parties}
      targets={targets}
      can={closed ? { move: false, adjust: false, transfer: false, request: false, money: flags.money } : flags}
    />
  );
}
