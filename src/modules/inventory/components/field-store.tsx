"use client";
/**
 * The site store on the phone (engineer, storekeeper). Everything it needs for a site is kept on the phone, so it
 * opens and records without signal; writes go straight to the server, or wait in the outbox.
 */
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Check,
  ClipboardList,
  CloudOff,
  PackageX,
  Truck,
  Undo2,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { QtyText } from "@/components/trust/money-text";
import { PlanBar } from "@/components/trust/plan-bar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCachedRead } from "@/field/cache";
import { api } from "@/field/device";
import { watchOutbox } from "@/field/outbox/outbox";
import { mediaStep } from "@/field/photos";
import { sendOrQueue, type Sent } from "@/field/send";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeArabic } from "@/lib/arabic";
import { formatQty } from "@/lib/money";
import type { MaterialOption, MovementRow, PurchaseRequestRow, StoreRow } from "../repo";
import { LastMovements, MyRequests } from "./field-records";
import { ReasonSheet, RequestSheet, TransferSheet } from "./field-sheets";
import {
  MovementForm,
  type FormType,
  type MovementOutcome,
  type MovementPayload,
  type SiteFiles,
} from "./movement-form";

type Project = { id: string; name: string; code: string; status: string };
type Store = {
  rows: StoreRow[];
  incoming: { id: string; material: string; qty: string; unit: string; from: string }[];
  requests: PurchaseRequestRow[];
  movements: MovementRow[];
  materials: MaterialOption[];
  evidence: { photo: boolean; signature: boolean };
};
type Party = { id: string; name: string };
type Parties = { suppliers: Party[]; contractors: Party[] };
export type StoreSection = "store" | "requests" | "movements";

const BUTTONS: { type: FormType; key: string; icon: typeof ArrowDownToLine }[] = [
  { type: "RECEIPT", key: "receipt", icon: ArrowDownToLine },
  { type: "ISSUE", key: "issue", icon: ArrowUpFromLine },
  { type: "RETURN_FROM_WORKER", key: "returnFromWorker", icon: Undo2 },
  { type: "WRITE_OFF", key: "writeOff", icon: PackageX },
];

export function FieldStore({
  projects,
  canTransfer = false,
  initialProject,
  initialSection = "store",
}: {
  projects: Project[];
  canTransfer?: boolean;
  initialProject?: string;
  initialSection?: StoreSection;
}) {
  const t = useTranslations("fieldStore");
  const ts = useTranslations("stock");
  const tc = useTranslations("common");
  const errorText = useErrorText();
  const [ask, confirmDialog] = useConfirm();
  const [projectId, setProjectId] = useState(
    projects.some((p) => p.id === initialProject) ? initialProject! : (projects[0]?.id ?? ""),
  );
  const [section, setSection] = useState<StoreSection>(initialSection);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((x) => x + 1), []);
  const [open, setOpen] = useState<{ type: FormType; requestId?: string } | null>(null);
  const [requesting, setRequesting] = useState<{ editing: PurchaseRequestRow | null } | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [overConfirm, setOverConfirm] = useState<{ id: string; overQty: string } | null>(null);
  const [handled, setHandled] = useState<string[]>([]);

  const store = useCachedRead<Store>(
    projectId ? `store:${projectId}` : null,
    `/api/v1/field/projects/${projectId}/store`,
    version,
  );
  const parties = useCachedRead<Parties>("parties", "/api/v1/field/parties", version);
  const data = store.data;

  // the page itself must also open without signal; and what left the outbox changes what the store holds
  useEffect(() => {
    if (navigator.serviceWorker?.controller)
      void caches
        .open("field-pages")
        .then((c) => c.add("/field/store"))
        .catch(() => undefined);
    let before = 0;
    return watchOutbox((items) => {
      const n = items.filter((i) => i.url.startsWith("/api/v1/field/")).length;
      if (n < before) reload();
      before = n;
    });
  }, [reload]);

  const show = (project: string, next: StoreSection) => {
    setProjectId(project);
    setSection(next);
    window.history.replaceState(null, "", `?project=${project}&tab=${next}`);
  };

  const materials = data?.materials;
  const search = useCallback(
    async (q: string): Promise<MaterialOption[]> => {
      const kept = materials ?? [];
      if (!q) return kept;
      const r = await api<MaterialOption[]>(`/api/v1/field/projects/${projectId}/materials?q=${encodeURIComponent(q)}`);
      if (r.ok) return r.data;
      const key = normalizeArabic(q);
      return kept.filter((m) => normalizeArabic(m.name).includes(key));
    },
    [projectId, materials],
  );

  /** The toast and the refresh after any write; false when the server refused it. */
  const settle = <T,>(sent: Sent<T>, done: string) => {
    if (!sent.queued && !sent.result.ok) return false;
    toast.success(sent.queued ? t("queued") : done);
    reload();
    return true;
  };

  if (projects.length === 0)
    return (
      <Card>
        <EmptyState title={t("noProjects")} />
      </Card>
    );
  const current = projects.find((p) => p.id === projectId);

  const submitMovement = async (
    p: MovementPayload,
    meta: { materialName: string; unitName: string; files: SiteFiles },
  ) => {
    const label = `${ts(`types.${p.type}`)} — ${meta.materialName} ${formatQty(p.qty)} ${meta.unitName} — ${current?.name ?? ""}`;
    const { photo, signature } = meta.files;
    const sent = await sendOrQueue<MovementOutcome>([
      ...(photo ? [mediaStep(projectId, photo.blob, `${t("photoOf")} ${label}`, "RECEIPT", photo.id, photo)] : []),
      ...(signature
        ? [mediaStep(projectId, signature.blob, `${t("signature")} — ${label}`, "SIGNATURE", signature.id)]
        : []),
      { url: "/api/v1/field/stock/movements", body: { ...p }, label },
    ]);
    return sent.queued
      ? { ok: true as const, data: { movementId: p.clientMutationId, status: "QUEUED", overQty: null } }
      : sent.result;
  };

  const confirm = async (id: string, varianceReason?: string) => {
    const sent = await sendOrQueue<{ status: string }>([
      {
        url: `/api/v1/field/stock/transfers/${id}/confirm`,
        body: { varianceReason: varianceReason ?? null },
        label: `${ts("confirm")} — ${data?.incoming.find((x) => x.id === id)?.material ?? ""}`,
      },
    ]);
    if (!sent.queued && !sent.result.ok) {
      const r = sent.result;
      const over = Array.isArray(r.details) ? (r.details as { overQty?: string }[]).find((d) => d.overQty) : undefined;
      if (over?.overQty && !varianceReason) return setOverConfirm({ id, overQty: over.overQty });
      return void toast.error(errorText(r));
    }
    setHandled((x) => [...x, id]);
    settle(
      sent,
      sent.queued || !sent.result.ok || sent.result.data.status === "POSTED" ? ts("confirmed") : ts("pendingApproval"),
    );
  };

  const withdraw = async (r: PurchaseRequestRow) => {
    const names = r.lines.map((l) => l.material).join("، ");
    if (!(await ask({ title: t("withdrawTitle"), body: names, action: t("withdraw"), danger: true }))) return;
    const sent = await sendOrQueue([
      { url: `/api/v1/field/purchase-requests/${r.id}/cancel`, body: {}, label: `${t("withdraw")} — ${names}` },
    ]);
    if (!settle(sent, t("withdrawn")) && !sent.queued && !sent.result.ok) toast.error(errorText(sent.result));
  };

  // a handed-over site takes nothing new: only what inventory/core still accepts is offered
  const handedOver = current?.status === "HANDED_OVER";
  const incoming = data?.incoming.filter((r) => !handled.includes(r.id)) ?? [];
  const mine = data?.requests.filter((r) => r.mine) ?? [];
  // whoever moves stock between sites (the storekeeper) follows every request, not only their own
  const listed = canTransfer ? (data?.requests ?? []) : mine;
  const waiting = listed.filter((r) => r.status === "PENDING").length;
  const targets = projects.filter((p) => p.id !== projectId && ["PLANNED", "ACTIVE", "ON_HOLD"].includes(p.status));

  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      {projects.length > 1 ? (
        <div role="group" aria-label={t("pickProject")} className="flex gap-2 overflow-x-auto pb-1">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === projectId}
              onClick={() => show(p.id, section)}
              className="min-h-11 shrink-0 rounded-full border border-ink-200 px-4 text-sm text-ink-700 aria-pressed:border-ink-950 aria-pressed:bg-ink-950 aria-pressed:text-cream"
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink-500">{current?.name}</p>
      )}

      {store.savedAt ? (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-ink-100 p-3 text-sm text-ink-700">
          <CloudOff aria-hidden className="size-4 shrink-0" />
          <span>
            {t("savedCopy")} <DateText value={new Date(store.savedAt)} time />
          </span>
        </p>
      ) : null}

      {handedOver ? (
        <p role="note" className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
          {ts("handedOverHint")}
        </p>
      ) : null}

      <section aria-label={t("actions")} className="phone-pair gap-3 sm:grid-cols-2">
        {(handedOver ? BUTTONS.filter((b) => b.type === "WRITE_OFF") : BUTTONS).map((b) => (
          <Button
            key={b.type}
            size="lg"
            variant={b.type === "RECEIPT" ? "gold" : "secondary"}
            className="h-20 flex-col gap-1 text-base"
            disabled={!data}
            onClick={() => setOpen({ type: b.type })}
          >
            <b.icon aria-hidden className="size-6" />
            {t(b.key)}
          </Button>
        ))}
        <Button
          variant="secondary"
          className="min-h-12"
          disabled={!data}
          onClick={() => setOpen({ type: "RETURN_TO_SUPPLIER" })}
        >
          <Truck aria-hidden className="rtl:-scale-x-100" />
          {t("returnToSupplier")}
        </Button>
        {handedOver ? null : (
          <Button
            variant="secondary"
            className="min-h-12"
            disabled={!data}
            onClick={() => setRequesting({ editing: null })}
          >
            <ClipboardList aria-hidden />
            {t("request")}
          </Button>
        )}
        {canTransfer ? (
          <Button variant="secondary" className="min-h-12" disabled={!data} onClick={() => setTransferring(true)}>
            <ArrowLeftRight aria-hidden />
            {t("transfer")}
          </Button>
        ) : null}
      </section>

      <InlineError error={store.error ? errorText(store.error) : null} />
      {store.error || store.savedAt ? (
        <Button variant="secondary" className="min-h-12 w-full" onClick={store.retry}>
          {tc("retry")}
        </Button>
      ) : null}

      {incoming.length ? (
        <Card>
          <h2 className="mb-2 font-medium text-ink-900">{ts("incoming")}</h2>
          <ul className="space-y-3">
            {incoming.map((r) => (
              <li key={r.id} className="rounded-xl bg-gold-50 p-3">
                <p className="font-medium text-ink-900">
                  {r.material} · <QtyText value={r.qty} unit={r.unit} />
                </p>
                <p className="text-xs text-ink-500">
                  {ts("from")}: {r.from}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {handedOver ? null : (
                    <Button className="min-h-11 flex-1" onClick={() => confirm(r.id)}>
                      <Check aria-hidden />
                      {ts("confirm")}
                    </Button>
                  )}
                  <Button className="min-h-11" variant="secondary" onClick={() => setRejecting(r.id)}>
                    <X aria-hidden />
                    {ts("rejectTransfer")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Tabs value={section} onValueChange={(v) => show(projectId, v as StoreSection)}>
        <TabsList aria-label={t("sections")}>
          <TabsTrigger value="store">{t("planList")}</TabsTrigger>
          <TabsTrigger value="requests">
            {canTransfer ? t("siteRequests") : t("myRequests")}
            {waiting ? <TabCount n={waiting} /> : null}
          </TabsTrigger>
          <TabsTrigger value="movements">{t("lastMovements")}</TabsTrigger>
        </TabsList>
        {!data ? (
          store.error ? null : (
            <div className="mt-3 space-y-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )
        ) : (
          <>
            <TabsContent value="store" className="mt-3">
              <h2 className="sr-only">{t("planList")}</h2>
              {data.rows.length === 0 ? (
                <Card>
                  <EmptyState title={ts("empty")} body={ts("emptyBody")} />
                </Card>
              ) : (
                <ul className="space-y-2">
                  {data.rows.map((r) => (
                    <li key={r.materialId}>
                      <Card className="p-4">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-medium text-ink-900">{r.name}</p>
                          {r.over ? (
                            <span className="flex items-center gap-1 text-sm text-danger-600">
                              <AlertTriangle aria-hidden className="size-3.5" />
                              {ts("overText", { qty: formatQty(r.variance ?? r.received) })}
                            </span>
                          ) : null}
                        </div>
                        <PlanBar
                          percent={r.percent}
                          label={ts("barLabel", {
                            name: r.name,
                            received: formatQty(r.received),
                            plan: formatQty(r.revised ?? "0"),
                          })}
                          className="my-2"
                        />
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                          <span>
                            {ts("onHand")}: <QtyText value={r.onHand} unit={r.unit} className="text-ink-900" />
                          </span>
                          {r.remaining ? (
                            <span>
                              {ts("remaining")}: <QtyText value={r.remaining} unit={r.unit} />
                            </span>
                          ) : null}
                        </div>
                      </Card>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>
            <TabsContent value="requests" className="mt-3">
              <MyRequests
                requests={listed}
                siteWide={canTransfer}
                handedOver={handedOver}
                onReceive={(r) => setOpen({ type: "RECEIPT", requestId: r.id })}
                onEdit={(r) => setRequesting({ editing: r })}
                onWithdraw={withdraw}
              />
            </TabsContent>
            <TabsContent value="movements" className="mt-3">
              <LastMovements rows={data.movements} />
            </TabsContent>
          </>
        )}
      </Tabs>

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{open ? ts(`types.${open.type}`) : ""}</SheetTitle>
            <SheetDescription>{current?.name}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            {open && data ? (
              <MovementForm
                key={open.type}
                projectId={projectId}
                types={[open.type]}
                big
                offlineOk
                searchMaterials={search}
                suppliers={parties.data?.suppliers ?? []}
                contractors={parties.data?.contractors ?? []}
                site={{
                  stamp: current?.code ?? "",
                  requirePhoto: data.evidence.photo,
                  requireSignature: data.evidence.signature,
                }}
                requests={data.requests}
                initialRequestId={open.requestId}
                submit={submitMovement}
                onDone={(r) => {
                  toast.success(
                    r.status === "QUEUED" ? t("queued") : r.status === "POSTED" ? ts("posted") : ts("pendingApproval"),
                  );
                  setOpen(null);
                  reload();
                }}
              />
            ) : null}
          </SheetBody>
        </SheetContent>
      </Sheet>

      {requesting && data ? (
        <RequestSheet
          projectId={projectId}
          editing={requesting.editing}
          materials={data.materials}
          rows={data.rows}
          search={search}
          onClose={() => setRequesting(null)}
          onDone={(queued) => {
            toast.success(queued ? t("queued") : ts("requested"));
            setRequesting(null);
            reload();
          }}
        />
      ) : null}
      {transferring && data ? (
        <TransferSheet
          projectId={projectId}
          materials={data.materials}
          targets={targets}
          onClose={() => setTransferring(false)}
          onDone={(queued) => {
            toast.success(queued ? t("queued") : ts("transferred"));
            setTransferring(false);
            reload();
          }}
        />
      ) : null}
      {overConfirm ? (
        <ReasonSheet
          title={ts("confirm")}
          label={ts("varianceReason")}
          note={ts("overPlan", { qty: formatQty(overConfirm.overQty) })}
          onClose={() => setOverConfirm(null)}
          onSubmit={async (reason) => {
            const id = overConfirm.id;
            setOverConfirm(null);
            await confirm(id, reason);
            return null;
          }}
        />
      ) : null}
      {rejecting ? (
        <ReasonSheet
          title={ts("rejectTransfer")}
          label={ts("rejectReason")}
          note={t("rejectHint")}
          onClose={() => setRejecting(null)}
          onSubmit={async (reason) => {
            const id = rejecting;
            const sent = await sendOrQueue([
              {
                url: `/api/v1/field/stock/transfers/${id}/reject`,
                body: { reason },
                label: `${ts("rejectTransfer")} — ${data?.incoming.find((x) => x.id === id)?.material ?? ""}`,
              },
            ]);
            if (!sent.queued && !sent.result.ok) return errorText(sent.result);
            setHandled((x) => [...x, id]);
            setRejecting(null);
            settle(sent, ts("rejected"));
            return null;
          }}
        />
      ) : null}
      {confirmDialog}
    </div>
  );
}
