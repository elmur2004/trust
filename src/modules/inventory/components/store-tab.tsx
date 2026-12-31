"use client";
import { ArrowLeftRight, Check, ClipboardList, Download, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { type CSSProperties, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { PlanBar } from "@/components/trust/plan-bar";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, useUrlParams } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner, useErrorText } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { formatQty } from "@/lib/money";
import { MovementStatusChip } from "@/modules/projects/components/status";
import {
  cancelPurchaseRequestAction,
  confirmTransferAction,
  createPurchaseRequestAction,
  postMovementAction,
  rejectTransferAction,
  resubmitPurchaseRequestAction,
  reverseMovementAction,
  searchMaterialsAction,
} from "../actions";
import type { MaterialOption, MovementRow, PurchaseRequestRow, StoreFilter, StoreRow } from "../repo";
import { MaterialPicker } from "./material-picker";
import { MovementForm, type FormType } from "./movement-form";
import { ProofThumbs } from "./proof-thumbs";
import { TransferDialog } from "./transfer-dialog";

type Party = { id: string; name: string };

export interface StoreTabProps {
  projectId: string;
  filter: StoreFilter;
  totalRows: number;
  rows: StoreRow[];
  /** Set when the history shows one material only. */
  material: { id: string; name: string } | null;
  history: { rows: MovementRow[]; total: number; pageSize: number };
  pageNo: number;
  incoming: { id: string; material: string; qty: string; unit: string; from: string; reason: string | null }[];
  requests: PurchaseRequestRow[];
  parties: { suppliers: Party[]; contractors: Party[] };
  targets: { id: string; code: string; name: string }[];
  can: { move: boolean; adjust: boolean; transfer: boolean; request: boolean; approve: boolean; money: boolean };
  /** The site was handed over: nothing new comes in or goes to workers (inventory/core). */
  handedOver?: boolean;
}

const isZero = (qty: string) => /^0(\.0+)?$/.test(qty);

export function StoreTab(props: StoreTabProps) {
  const { projectId, rows, filter, handedOver = false } = props;
  const can = handedOver ? { ...props.can, request: false } : props.can;
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const router = useRouter();
  const { set } = useUrlParams();
  const [dlg, setDlg] = useState<"move" | "transfer" | "request" | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [editing, setEditing] = useState<PurchaseRequestRow | null>(null);
  const closeDlg = () => {
    setDlg(null);
    setReceiving(null);
    setEditing(null);
  };
  // a notification or an approval card names the part of the tab it is about
  const section = useSearchParams().get("tab");
  useEffect(() => {
    const id = section === "movements" ? "history" : section;
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [section]);
  const [reversing, setReversing] = useState<MovementRow | null>(null);
  const search = useCallback(
    async (q: string): Promise<MaterialOption[]> => {
      const r = await searchMaterialsAction({ projectId, q: q || undefined });
      return r.ok ? r.data : [];
    },
    [projectId],
  );
  const types: FormType[] = [
    ...(can.move && !handedOver ? (["RECEIPT", "ISSUE", "RETURN_FROM_WORKER"] as const) : []),
    ...(can.move ? (["RETURN_TO_SUPPLIER", "WRITE_OFF"] as const) : []),
    ...(can.adjust ? (["ADJUST_IN", "ADJUST_OUT"] as const) : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("filters.label")} className="flex flex-wrap gap-1">
          {(["attention", "all", "over", "notReceived", "low"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => set({ filter: f, page: null })}
              className="min-h-9 rounded-full border border-ink-200 px-3 text-sm text-ink-700 aria-pressed:border-ink-950 aria-pressed:bg-ink-950 aria-pressed:text-cream pointer-coarse:min-h-11"
            >
              {t(`filters.${f}`)}
            </button>
          ))}
        </div>
        <div className="ms-auto flex flex-wrap gap-2">
          {can.request ? (
            <Button variant="secondary" onClick={() => setDlg("request")}>
              <ClipboardList aria-hidden />
              {t("newPurchaseRequest")}
            </Button>
          ) : null}
          {can.transfer ? (
            <Button variant="secondary" onClick={() => setDlg("transfer")}>
              <ArrowLeftRight aria-hidden />
              {t("transfer")}
            </Button>
          ) : null}
          {types.length ? (
            <Button onClick={() => setDlg("move")}>
              <Plus aria-hidden />
              {t("record")}
            </Button>
          ) : null}
        </div>
      </div>

      {handedOver ? (
        <p role="note" className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
          {t("handedOverHint")}
        </p>
      ) : null}

      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 && props.totalRows > 0 ? (
          <EmptyState
            title={t("filteredEmpty")}
            action={
              <Button variant="secondary" onClick={() => set({ filter: "all", page: null })}>
                {t("showAllMaterials")}
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState title={t("empty")} body={t("emptyBody")} />
        ) : (
          <Table stack caption={t("title")} style={{ "--stack-cols": 3 } as CSSProperties}>
            <THead>
              <tr>
                <Th>{t("material")}</Th>
                <Th numeric>{t("plan")}</Th>
                <Th numeric>{t("received")}</Th>
                <Th numeric>{t("issued")}</Th>
                <Th numeric>{t("returned")}</Th>
                <Th numeric>{t("onHand")}</Th>
                <Th>{t("progress")}</Th>
                <Th numeric>{t("variance")}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.materialId} data-testid={`stock-row-${r.materialId}`}>
                  <Td lead>
                    <Link
                      href={`?filter=${filter}&material=${r.materialId}#history`}
                      className="tap-area font-medium text-ink-900 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-950"
                    >
                      {r.name}
                    </Link>{" "}
                    <span className="ms-1 text-xs text-ink-500">{r.unit}</span>
                    {!r.inPlan ? (
                      <StatusChip tone="warning" className="ms-2">
                        {t("notInPlan")}
                      </StatusChip>
                    ) : null}
                  </Td>
                  <Td numeric label={t("plan")}>
                    {r.revised ? <QtyText value={r.revised} /> : "—"}
                    {r.planned && r.revised && r.planned !== r.revised ? (
                      <span className="block text-xs text-ink-500">
                        <span className="sr-only">{t("originalPlan")}: </span>
                        <bdi dir="ltr" className="line-through">
                          {formatQty(r.planned)}
                        </bdi>
                      </span>
                    ) : null}
                  </Td>
                  <Td numeric label={t("received")}>
                    <QtyText value={r.received} />
                  </Td>
                  {/* on a phone the empty counters and what the bar already says are left out: 30 materials stay scannable */}
                  <Td numeric label={t("issued")} wideOnly={isZero(r.issued)}>
                    <QtyText value={r.issued} />
                  </Td>
                  <Td numeric label={t("returned")} wideOnly={isZero(r.returned)}>
                    <QtyText value={r.returned} />
                  </Td>
                  <Td numeric className={r.low ? "text-warning-700" : undefined} label={t("onHand")}>
                    <QtyText value={r.onHand} />
                    {r.low ? <span className="block text-xs">{t("filters.low")}</span> : null}
                  </Td>
                  <Td className="min-w-32" full>
                    <PlanBar
                      percent={r.percent}
                      label={t("barLabel", {
                        name: r.name,
                        received: formatQty(r.received),
                        plan: formatQty(r.revised ?? "0"),
                      })}
                    />
                  </Td>
                  <Td numeric label={t("variance")} wideOnly={!r.over} full>
                    {r.over ? (
                      <span className="text-danger-600">
                        {t("overText", { qty: formatQty(r.variance ?? r.received) })}
                      </span>
                    ) : r.remaining && r.remaining !== "0.000" ? (
                      <span className="text-ink-500">{t("remainingText", { qty: formatQty(r.remaining) })}</span>
                    ) : (
                      "—"
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Incoming
          projectId={projectId}
          rows={props.incoming}
          canAct={can.move || can.transfer}
          canConfirm={!handedOver}
        />
        <Requests
          projectId={projectId}
          rows={props.requests}
          can={can}
          canReceive={can.move && !handedOver}
          onReceive={(r) => {
            setReceiving(r.id);
            setDlg("move");
          }}
          onEdit={(r) => {
            setEditing(r);
            setDlg("request");
          }}
        />
      </div>

      <History {...props} onReverse={setReversing} />

      <Sheet open={dlg === "move"} onOpenChange={(v) => !v && closeDlg()}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{t("recordTitle")}</SheetTitle>
            <SheetDescription>{t("reverseHint")}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            {dlg === "move" ? (
              <MovementForm
                projectId={projectId}
                types={types}
                initialType={receiving ? "RECEIPT" : undefined}
                requests={props.requests}
                initialRequestId={receiving}
                searchMaterials={search}
                suppliers={props.parties.suppliers}
                contractors={props.parties.contractors}
                showCost={can.money}
                submit={(p) => postMovementAction(p)}
                onCancel={closeDlg}
                onDone={(r) => {
                  toast.success(r.status === "POSTED" ? t("posted") : t("pendingApproval"));
                  closeDlg();
                  router.refresh();
                }}
              />
            ) : null}
          </SheetBody>
        </SheetContent>
      </Sheet>
      {dlg === "transfer" ? <TransferDialog from={projectId} targets={props.targets} onClose={closeDlg} /> : null}
      {dlg === "request" ? (
        <RequestDialog projectId={projectId} editing={editing} search={search} onClose={closeDlg} />
      ) : null}
      {reversing ? <ReverseDialog projectId={projectId} row={reversing} onClose={() => setReversing(null)} /> : null}
    </div>
  );
}

function Incoming({
  projectId,
  rows,
  canAct,
  canConfirm,
}: {
  projectId: string;
  rows: StoreTabProps["incoming"];
  canAct: boolean;
  canConfirm: boolean;
}) {
  const t = useTranslations("stock");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <Card id="incoming" className="scroll-mt-20">
      <h2 className="mb-2 font-medium text-ink-900">{t("incoming")}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">{t("incomingEmpty")}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink-900">
                  {r.material} · <QtyText value={r.qty} unit={r.unit} />
                </p>
                <p className="text-xs text-ink-500">
                  {t("from")}: {r.from}
                </p>
              </div>
              {canAct ? (
                <>
                  {canConfirm ? (
                    <Button size="sm" loading={pending && confirming === r.id} onClick={() => setConfirming(r.id)}>
                      <Check aria-hidden />
                      {t("confirm")}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setError(null);
                      setRejecting(r.id);
                    }}
                  >
                    <X aria-hidden />
                    {t("rejectTransfer")}
                  </Button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {confirming ? (
        <ConfirmTransferDialog
          projectId={projectId}
          movementId={confirming}
          onClose={() => {
            setConfirming(null);
            router.refresh();
          }}
        />
      ) : null}
      {rejecting ? (
        <ReasonDialog
          title={t("rejectTransfer")}
          label={t("rejectReason")}
          busy={pending}
          error={error}
          onClose={() => {
            setError(null);
            setRejecting(null);
            // whatever happened meanwhile (confirmed on site) shows now
            router.refresh();
          }}
          onSubmit={(reason, done) =>
            run(
              () => rejectTransferAction({ projectId, movementId: rejecting, reason }),
              () => {
                toast.success(t("rejected"));
                done();
                setRejecting(null);
                router.refresh();
              },
              { inline: true },
            )
          }
        />
      ) : null}
    </Card>
  );
}

function ConfirmTransferDialog({
  projectId,
  movementId,
  onClose,
}: {
  projectId: string;
  movementId: string;
  onClose: () => void;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const errorText = useErrorText();
  const [overQty, setOverQty] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await confirmTransferAction({ projectId, movementId, varianceReason: overQty ? reason || null : null });
    setBusy(false);
    if (r.ok) {
      toast.success(r.data.status === "POSTED" ? t("confirmed") : t("pendingApproval"));
      onClose();
      return;
    }
    const over = Array.isArray(r.details) ? (r.details as { overQty?: string }[]).find((d) => d.overQty) : undefined;
    if (over?.overQty && !overQty) setOverQty(over.overQty);
    else setError(errorText(r));
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("confirm")}</DialogTitle>
        <DialogDescription>{t("transferHint")}</DialogDescription>
        <div className="mt-4 space-y-3">
          {overQty ? (
            <div role="alert" className="space-y-2 rounded-xl bg-warning-50 p-3">
              <p className="text-sm font-medium text-warning-700">{t("overPlan", { qty: formatQty(overQty) })}</p>
              <Field id="ct-reason" label={t("varianceReason")}>
                <Textarea
                  id="ct-reason"
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                />
              </Field>
            </div>
          ) : null}
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button loading={busy} onClick={go} disabled={!!overQty && reason.trim().length < 3}>
              {t("confirm")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Requests({
  projectId,
  rows,
  can,
  canReceive,
  onReceive,
  onEdit,
}: {
  projectId: string;
  rows: PurchaseRequestRow[];
  can: StoreTabProps["can"];
  canReceive: boolean;
  onReceive: (r: PurchaseRequestRow) => void;
  onEdit: (r: PurchaseRequestRow) => void;
}) {
  const t = useTranslations("stock");
  const tf = useTranslations("fieldStore");
  const router = useRouter();
  const [ask, confirmDialog] = useConfirm();
  const { run, pending } = useActionRunner();
  const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", CANCELLED: "neutral" } as const;
  const withdraw = async (r: PurchaseRequestRow) => {
    const body = r.lines.map((l) => l.material).join("، ");
    if (!(await ask({ title: tf("withdrawTitle"), body, action: tf("withdraw"), danger: true }))) return;
    run(
      () => cancelPurchaseRequestAction({ projectId, requestId: r.id }),
      () => {
        toast.success(tf("withdrawn"));
        router.refresh();
      },
    );
  };
  return (
    <Card id="requests" className="scroll-mt-20">
      <h2 className="mb-2 font-medium text-ink-900">{t("purchaseRequests")}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">{t("requestsEmpty")}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {rows.map((r) => {
            const mayChange = can.request && (r.mine || can.approve);
            return (
              <li key={r.id} className="space-y-2 py-3" data-testid="purchase-request">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip tone={r.returned ? "danger" : r.complete ? "gold" : TONE[r.status]}>
                    {r.returned ? tf("returned") : r.complete ? tf("complete") : t(`requestStatus.${r.status}`)}
                  </StatusChip>
                  <span className="text-xs text-ink-500">
                    <DateText value={r.createdAt} />
                  </span>
                  {r.neededBy ? (
                    <span className="text-xs text-ink-500">
                      {t("neededBy")}: <DateText value={r.neededBy} />
                    </span>
                  ) : null}
                </div>
                <ul className="space-y-1 text-sm text-ink-700">
                  {r.lines.map((l, i) => (
                    <li key={i}>
                      {l.material} · <QtyText value={l.qty} unit={l.unit} />
                      {l.overPlan ? <span className="ms-2 text-xs text-warning-700">{t("overPlanLine")}</span> : null}
                      {r.status === "APPROVED" ? (
                        <span className="block text-xs text-ink-500">
                          {t("receivedOf", { received: formatQty(l.received), qty: formatQty(l.qty), unit: l.unit })}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {r.note ? <p className="text-xs text-ink-500">{r.note}</p> : null}
                {r.decisionNote ? (
                  <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
                    {t("managerNote", { note: r.decisionNote })}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {r.status === "APPROVED" && !r.complete && canReceive ? (
                    <Button size="sm" variant="secondary" onClick={() => onReceive(r)}>
                      <Download aria-hidden />
                      {tf("receiveRequest")}
                    </Button>
                  ) : null}
                  {r.returned && mayChange ? (
                    <Button size="sm" variant="secondary" onClick={() => onEdit(r)}>
                      <Pencil aria-hidden />
                      {tf("editRequest")}
                    </Button>
                  ) : null}
                  {r.status === "PENDING" && (r.mine || can.approve) ? (
                    <Button size="sm" variant="quiet-danger" loading={pending} onClick={() => withdraw(r)}>
                      <Trash2 aria-hidden />
                      {tf("withdraw")}
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {confirmDialog}
    </Card>
  );
}

function History({
  history,
  material,
  filter,
  pageNo,
  can,
  onReverse,
}: StoreTabProps & { onReverse: (r: MovementRow) => void }) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  return (
    <Card id="history" className="scroll-mt-20 overflow-clip p-0 md:p-0">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-3">
        <h2 className="font-medium text-ink-900">{t("history")}</h2>
        {material ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-ink-100 ps-3 text-sm text-ink-900">
            {t("historyOf", { name: material.name })}
            <Link
              href={`?filter=${filter}#history`}
              aria-label={t("historyAll")}
              className="grid size-9 place-items-center rounded-full hover:bg-ink-200 pointer-coarse:size-11"
            >
              <X aria-hidden className="size-4" />
            </Link>
          </span>
        ) : null}
      </div>
      {history.rows.length === 0 ? (
        <EmptyState title={material ? t("historyMaterialEmpty") : t("historyEmpty")} />
      ) : (
        <Table stack caption={t("history")}>
          <THead>
            <tr>
              <Th>{t("when")}</Th>
              <Th>{t("type")}</Th>
              <Th>{t("material")}</Th>
              <Th numeric>{t("qty")}</Th>
              <Th>{t("party")}</Th>
              <Th>{t("details")}</Th>
              <Th>{t("by")}</Th>
              {can.money ? <Th numeric>{t("cost")}</Th> : null}
              <Th>
                <span className="sr-only">{t("reverse")}</span>
              </Th>
            </tr>
          </THead>
          <TBody>
            {history.rows.map((m) => (
              <Tr key={m.id}>
                <Td className="whitespace-nowrap tabular" label={t("when")}>
                  <DateText value={m.occurredAt} />
                </Td>
                <Td label={t("type")}>
                  <span className="block">{t(`types.${m.type}`)}</span>
                  {m.reversesType ? <span className="text-xs text-ink-500">{t(`types.${m.reversesType}`)}</span> : null}
                  {m.status !== "POSTED" ? <MovementStatusChip status={m.status} /> : null}
                  {m.reversed ? (
                    <StatusChip tone="neutral" className="ms-1">
                      {t("reversed")}
                    </StatusChip>
                  ) : null}
                </Td>
                <Td className="text-ink-900" lead>
                  {m.material}
                </Td>
                <Td numeric label={t("qty")}>
                  <QtyText value={m.qty} unit={m.unit} />
                </Td>
                <Td className="text-sm" label={t("party")}>
                  {m.party ?? m.otherSite ?? "—"}
                </Td>
                <Td
                  className="text-sm"
                  label={t("details")}
                  full
                  wideOnly={!m.reason && !m.variance && !m.photoIds.length && !m.signatureId && !m.bill}
                >
                  {m.reason ? <span className="block text-xs text-ink-700">{m.reason}</span> : null}
                  {m.variance ? (
                    <span className="block text-xs text-warning-700">
                      {t("overText", { qty: formatQty(m.variance.overQty) })} — {m.variance.reason}
                    </span>
                  ) : null}
                  {m.variance?.note ? (
                    <span className="block text-xs text-danger-600">
                      {m.status === "REJECTED"
                        ? t("refusedBecause", { note: m.variance.note })
                        : t("managerNote", { note: m.variance.note })}
                    </span>
                  ) : null}
                  {m.bill ? (
                    <Link
                      href={`/finance/bills/${m.bill.id}`}
                      className="block text-xs text-ink-700 underline underline-offset-4"
                    >
                      {t(m.bill.credit ? "onCredit" : "onBill", { number: m.bill.number ?? "—" })} — {t("finalCost")}:{" "}
                      <MoneyText value={m.bill.cost} />
                    </Link>
                  ) : null}
                  <ProofThumbs photoIds={m.photoIds} signatureId={m.signatureId} name={m.material} />
                </Td>
                <Td className="text-sm" label={t("by")}>
                  {m.by}
                </Td>
                {can.money ? (
                  <Td numeric label={t("cost")}>
                    {m.totalCost ? <MoneyText value={m.totalCost} /> : "—"}
                  </Td>
                ) : null}
                <Td>
                  {m.canReverse ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onReverse(m)}
                      aria-label={`${t("reverse")}: ${m.material}`}
                    >
                      <Undo2 aria-hidden className="rtl:-scale-x-100" />
                      {t("reverse")}
                    </Button>
                  ) : null}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <div className="p-3">
        <Pager
          total={history.total}
          pageSize={history.pageSize}
          page={pageNo}
          labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
        />
      </div>
    </Card>
  );
}

function ReverseDialog({ projectId, row, onClose }: { projectId: string; row: MovementRow; onClose: () => void }) {
  const t = useTranslations("stock");
  const router = useRouter();
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  // a receipt on a supplier bill is reversed only after the accountant voids the bill
  if (row.bill)
    return (
      <Dialog open onOpenChange={(v) => !v && onClose()}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{`${t("reverseTitle")}: ${row.material}`}</DialogTitle>
          <DialogDescription>
            {t(row.bill.credit ? "creditedNoReverse" : "billedNoReverse", { number: row.bill.number ?? "—" })}
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button asChild>
              <Link href={`/finance/bills/${row.bill.id}`}>{t(row.bill.credit ? "openCredit" : "openBill")}</Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  return (
    <ReasonDialog
      title={`${t("reverseTitle")}: ${t(`types.${row.type}`)} — ${row.material}`}
      description={t("reverseHint")}
      label={t("reverseReason")}
      busy={pending}
      error={error}
      onClose={onClose}
      onSubmit={(reason, done) =>
        run(
          () => reverseMovementAction({ projectId, movementId: row.id, reason }),
          () => {
            toast.success(t("reversedToast"));
            done();
            onClose();
            router.refresh();
          },
          { inline: true },
        )
      }
    />
  );
}

function ReasonDialog({
  title,
  description,
  label,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  title: string;
  description?: string;
  label: string;
  busy: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (reason: string, done: () => void) => void;
}) {
  const tc = useTranslations("common");
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{title}</DialogTitle>
        {description ? (
          <DialogDescription>{description}</DialogDescription>
        ) : (
          <DialogDescription className="sr-only">{title}</DialogDescription>
        )}
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(reason, () => setReason(""));
          }}
        >
          <Field id="rd-reason" label={label}>
            <Textarea
              id="rd-reason"
              rows={3}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={busy}>
              {title}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Line = { material: MaterialOption | null; unitId: string; qty: string; reason: string; over?: string };
const EMPTY_LINE: Line = { material: null, unitId: "", qty: "", reason: "" };

/** A returned request's lines, ready to correct. */
const linesOf = (r: PurchaseRequestRow): Line[] =>
  r.lines.map((l) => ({
    material: {
      id: l.materialId,
      name: l.material,
      inPlan: false,
      onHand: "0.000",
      units: [{ id: l.unitId, name: l.unit, factor: "1" }],
    },
    unitId: l.unitId,
    qty: l.qty.replace(/\.?0+$/, ""),
    reason: l.reason ?? "",
  }));

function RequestDialog({
  projectId,
  editing,
  search,
  onClose,
}: {
  projectId: string;
  /** The returned request being sent again. */
  editing: PurchaseRequestRow | null;
  search: (q: string) => Promise<MaterialOption[]>;
  onClose: () => void;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const errorText = useErrorText();
  const te = useTranslations("errors");
  const tf = useTranslations("fieldStore");
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>(() => (editing ? linesOf(editing) : [EMPTY_LINE]));
  const [neededBy, setNeededBy] = useState(editing?.neededBy ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mutationId] = useState(() => crypto.randomUUID());
  const upd = (i: number, patch: Partial<(typeof lines)[number]>) =>
    setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lines.some((l) => l.material)) return setError(t("materialRequired"));
    if (lines.some((l) => l.material && !(Number(l.qty) > 0))) return setError(te("QTY_POSITIVE"));
    setBusy(true);
    setError(null);
    const body = {
      projectId,
      neededBy: neededBy || null,
      note: note || null,
      clientMutationId: mutationId,
      lines: lines
        .filter((l) => l.material)
        .map((l) => ({ materialId: l.material!.id, qty: l.qty, unitId: l.unitId, reason: l.reason || null })),
    };
    const r = editing
      ? await resubmitPurchaseRequestAction({ ...body, requestId: editing.id })
      : await createPurchaseRequestAction(body);
    setBusy(false);
    if (r.ok) {
      toast.success(t("requested"));
      onClose();
      router.refresh();
      return;
    }
    const over = Array.isArray(r.details)
      ? (r.details as { materialId?: string; overQty?: string }[]).find((d) => d.overQty)
      : undefined;
    if (over?.materialId)
      setLines((ls) => ls.map((l) => (l.material?.id === over.materialId ? { ...l, over: over.overQty } : l)));
    setError(errorText(r));
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl" closeLabel={tc("close")}>
        <DialogTitle>{editing ? tf("editRequest") : t("newPurchaseRequest")}</DialogTitle>
        <DialogDescription>{t("requestHint")}</DialogDescription>
        <form className="mt-4 space-y-4" onSubmit={send} noValidate>
          {lines.map((l, i) => (
            <fieldset key={i} className="grid gap-2 rounded-xl border border-ink-100 p-3 sm:grid-cols-4">
              <legend className="sr-only">{t("material")}</legend>
              <div className="sm:col-span-2">
                <MaterialPicker
                  id={`pr-mat-${i}`}
                  search={search}
                  value={l.material}
                  onChange={(m) => upd(i, { material: m, unitId: m?.units[0]?.id ?? "" })}
                />
              </div>
              <Field id={`pr-qty-${i}`} label={t("qty")}>
                <Input
                  id={`pr-qty-${i}`}
                  dir="ltr"
                  inputMode="decimal"
                  required
                  value={l.qty}
                  onChange={(e) => upd(i, { qty: normalizeNumberInput(e.target.value) })}
                />
              </Field>
              <Field id={`pr-unit-${i}`} label={t("unit")}>
                <NativeSelect id={`pr-unit-${i}`} value={l.unitId} onChange={(e) => upd(i, { unitId: e.target.value })}>
                  {(l.material?.units ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {lines.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="justify-self-start sm:col-span-4"
                  aria-label={t("removeLine", { n: i + 1 })}
                  onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}
                >
                  <Trash2 aria-hidden />
                  {t("removeLine", { n: i + 1 })}
                </Button>
              ) : null}
              {l.over || l.reason ? (
                <div className="sm:col-span-4">
                  {l.over ? (
                    <p className="text-sm text-warning-700">{t("overPlan", { qty: formatQty(l.over) })}</p>
                  ) : null}
                  <Input
                    aria-label={t("lineReason")}
                    placeholder={t("lineReason")}
                    value={l.reason}
                    onChange={(e) => upd(i, { reason: e.target.value })}
                  />
                </div>
              ) : null}
            </fieldset>
          ))}
          <Button type="button" variant="ghost" size="sm" onClick={() => setLines((ls) => [...ls, EMPTY_LINE])}>
            <Plus aria-hidden />
            {t("addMaterial")}
          </Button>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="pr-needed" label={t("neededBy")}>
              <DateInput id="pr-needed" value={neededBy} onValueChange={(v) => setNeededBy(v)} />
            </Field>
            <Field id="pr-note" label={t("note")}>
              <Input id="pr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
            </Field>
          </div>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={busy}>
              {editing ? tf("sendAgain") : t("newPurchaseRequest")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
