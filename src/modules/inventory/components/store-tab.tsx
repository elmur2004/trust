"use client";
import { ArrowLeftRight, Check, ClipboardList, Plus, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type CSSProperties, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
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
  confirmTransferAction,
  createPurchaseRequestAction,
  createTransferAction,
  postMovementAction,
  rejectTransferAction,
  reverseMovementAction,
  searchMaterialsAction,
} from "../actions";
import type { MaterialOption, MovementRow, StoreFilter, StoreRow } from "../repo";
import { MovementForm, type FormType } from "./movement-form";

type Party = { id: string; name: string };

export interface StoreTabProps {
  projectId: string;
  filter: StoreFilter;
  totalRows: number;
  rows: StoreRow[];
  history: { rows: MovementRow[]; total: number; pageSize: number };
  pageNo: number;
  incoming: { id: string; material: string; qty: string; unit: string; from: string; reason: string | null }[];
  requests: {
    id: string;
    status: string;
    neededBy: string | null;
    note: string | null;
    createdAt: string;
    lines: { material: string; qty: string; unit: string; overPlan: boolean; reason: string | null }[];
  }[];
  parties: { suppliers: Party[]; contractors: Party[] };
  targets: { id: string; code: string; name: string }[];
  can: { move: boolean; adjust: boolean; transfer: boolean; request: boolean; money: boolean };
}

const isZero = (qty: string) => /^0(\.0+)?$/.test(qty);

export function StoreTab(props: StoreTabProps) {
  const { projectId, rows, filter, can } = props;
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const router = useRouter();
  const { set } = useUrlParams();
  const [dlg, setDlg] = useState<"move" | "transfer" | "request" | null>(null);
  const [reversing, setReversing] = useState<MovementRow | null>(null);
  const search = useCallback(
    async (q: string): Promise<MaterialOption[]> => {
      const r = await searchMaterialsAction({ projectId, q: q || undefined });
      return r.ok ? r.data : [];
    },
    [projectId],
  );
  const types: FormType[] = [
    ...(can.move ? (["RECEIPT", "ISSUE", "RETURN_FROM_WORKER", "RETURN_TO_SUPPLIER", "WRITE_OFF"] as const) : []),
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

      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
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
                    <span className="font-medium text-ink-900">{r.name}</span>{" "}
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
        <Incoming projectId={projectId} rows={props.incoming} canAct={can.move || can.transfer} />
        <Requests rows={props.requests} />
      </div>

      <History {...props} onReverse={setReversing} />

      <Sheet open={dlg === "move"} onOpenChange={(v) => !v && setDlg(null)}>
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
                searchMaterials={search}
                suppliers={props.parties.suppliers}
                contractors={props.parties.contractors}
                showCost={can.money}
                submit={(p) => postMovementAction(p)}
                onCancel={() => setDlg(null)}
                onDone={(r) => {
                  toast.success(r.status === "POSTED" ? t("posted") : t("pendingApproval"));
                  setDlg(null);
                  router.refresh();
                }}
              />
            ) : null}
          </SheetBody>
        </SheetContent>
      </Sheet>
      {dlg === "transfer" ? (
        <TransferDialog projectId={projectId} targets={props.targets} search={search} onClose={() => setDlg(null)} />
      ) : null}
      {dlg === "request" ? <RequestDialog projectId={projectId} search={search} onClose={() => setDlg(null)} /> : null}
      {reversing ? <ReverseDialog projectId={projectId} row={reversing} onClose={() => setReversing(null)} /> : null}
    </div>
  );
}

function Incoming({
  projectId,
  rows,
  canAct,
}: {
  projectId: string;
  rows: StoreTabProps["incoming"];
  canAct: boolean;
}) {
  const t = useTranslations("stock");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <Card>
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
                  <Button size="sm" loading={pending && confirming === r.id} onClick={() => setConfirming(r.id)}>
                    <Check aria-hidden />
                    {t("confirm")}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setRejecting(r.id)}>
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
          onClose={() => setRejecting(null)}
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

function Requests({ rows }: { rows: StoreTabProps["requests"] }) {
  const t = useTranslations("stock");
  const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", CANCELLED: "neutral" } as const;
  return (
    <Card>
      <h2 className="mb-2 font-medium text-ink-900">{t("purchaseRequests")}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">{t("requestsEmpty")}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {rows.map((r) => (
            <li key={r.id} className="py-2">
              <div className="flex items-center gap-2">
                <StatusChip tone={TONE[r.status as keyof typeof TONE] ?? "neutral"}>
                  {t(`requestStatus.${r.status}`)}
                </StatusChip>
                {r.neededBy ? (
                  <span className="text-xs text-ink-500">
                    {t("neededBy")}: <bdi dir="ltr">{r.neededBy}</bdi>
                  </span>
                ) : null}
              </div>
              <ul className="mt-1 text-sm text-ink-700">
                {r.lines.map((l, i) => (
                  <li key={i}>
                    {l.material} · <QtyText value={l.qty} unit={l.unit} />{" "}
                    {l.overPlan ? <span className="ms-2 text-xs text-warning-700">{t("overPlanLine")}</span> : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function History({ history, pageNo, can, onReverse }: StoreTabProps & { onReverse: (r: MovementRow) => void }) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  return (
    <Card className="overflow-clip p-0 md:p-0">
      <h2 className="px-4 pt-4 pb-3 font-medium text-ink-900">{t("history")}</h2>
      {history.rows.length === 0 ? (
        <EmptyState title={t("historyEmpty")} />
      ) : (
        <Table stack caption={t("history")}>
          <THead>
            <tr>
              <Th>{t("when")}</Th>
              <Th>{t("type")}</Th>
              <Th>{t("material")}</Th>
              <Th numeric>{t("qty")}</Th>
              <Th>{t("party")}</Th>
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
                  {m.party ?? m.otherSite ?? m.reason ?? "—"}
                  {m.variance ? <span className="block text-xs text-warning-700">{m.variance.reason}</span> : null}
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
  const { run, pending, error } = useActionRunner();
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

function MaterialSelect({
  search,
  value,
  onChange,
  id,
  label,
}: {
  search: (q: string) => Promise<MaterialOption[]>;
  value: MaterialOption | null;
  onChange: (m: MaterialOption | null) => void;
  id: string;
  label?: string;
}) {
  const t = useTranslations("stock");
  const [list, setList] = useState<MaterialOption[]>([]);
  useEffect(() => {
    let live = true;
    search("")
      .then((r) => live && setList(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [search]);
  return (
    <NativeSelect
      id={id}
      aria-label={label}
      required
      value={value?.id ?? ""}
      onChange={(e) => onChange(list.find((m) => m.id === e.target.value) ?? null)}
    >
      <option value="">{t("chooseMaterial")}</option>
      {list.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </NativeSelect>
  );
}

function TransferDialog({
  projectId,
  targets,
  search,
  onClose,
}: {
  projectId: string;
  targets: { id: string; code: string; name: string }[];
  search: (q: string) => Promise<MaterialOption[]>;
  onClose: () => void;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [to, setTo] = useState("");
  const [material, setMaterial] = useState<MaterialOption | null>(null);
  const [unitId, setUnitId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("transferTitle")}</DialogTitle>
        <DialogDescription>{t("transferHint")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!material) return;
            run(
              () =>
                createTransferAction({
                  fromProjectId: projectId,
                  toProjectId: to,
                  materialId: material.id,
                  qty,
                  unitId,
                  reason: reason || null,
                }),
              () => {
                toast.success(t("transferred"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="tr-to" label={t("toProject")}>
            <NativeSelect id="tr-to" required value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">—</option>
              {targets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="tr-mat" label={t("material")}>
            <MaterialSelect
              id="tr-mat"
              search={search}
              value={material}
              onChange={(m) => {
                setMaterial(m);
                setUnitId(m?.units[0]?.id ?? "");
              }}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="tr-qty" label={t("qty")}>
              <Input
                id="tr-qty"
                required
                dir="ltr"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(normalizeNumberInput(e.target.value))}
              />
            </Field>
            <Field id="tr-unit" label={t("unit")}>
              <NativeSelect id="tr-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                {(material?.units ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field id="tr-reason" label={`${t("reason")} (${tc("optional")})`}>
            <Input id="tr-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("transfer")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RequestDialog({
  projectId,
  search,
  onClose,
}: {
  projectId: string;
  search: (q: string) => Promise<MaterialOption[]>;
  onClose: () => void;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const errorText = useErrorText();
  const router = useRouter();
  const [lines, setLines] = useState<
    { material: MaterialOption | null; unitId: string; qty: string; reason: string; over?: string }[]
  >([{ material: null, unitId: "", qty: "", reason: "" }]);
  const [neededBy, setNeededBy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mutationId] = useState(() => crypto.randomUUID());
  const upd = (i: number, patch: Partial<(typeof lines)[number]>) =>
    setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await createPurchaseRequestAction({
      projectId,
      neededBy: neededBy || null,
      note: note || null,
      clientMutationId: mutationId,
      lines: lines
        .filter((l) => l.material)
        .map((l) => ({ materialId: l.material!.id, qty: l.qty, unitId: l.unitId, reason: l.reason || null })),
    });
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
        <DialogTitle>{t("newPurchaseRequest")}</DialogTitle>
        <DialogDescription>{t("overPlanLine")}</DialogDescription>
        <form className="mt-4 space-y-4" onSubmit={send}>
          {lines.map((l, i) => (
            <fieldset key={i} className="grid gap-2 rounded-xl border border-ink-100 p-3 sm:grid-cols-4">
              <legend className="sr-only">{t("material")}</legend>
              <div className="sm:col-span-2">
                <MaterialSelect
                  id={`pr-mat-${i}`}
                  label={t("material")}
                  search={search}
                  value={l.material}
                  onChange={(m) => upd(i, { material: m, unitId: m?.units[0]?.id ?? "" })}
                />
              </div>
              <Input
                aria-label={t("qty")}
                dir="ltr"
                inputMode="decimal"
                required
                value={l.qty}
                onChange={(e) => upd(i, { qty: normalizeNumberInput(e.target.value) })}
              />
              <NativeSelect
                aria-label={t("unit")}
                value={l.unitId}
                onChange={(e) => upd(i, { unitId: e.target.value })}
              >
                {(l.material?.units ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </NativeSelect>
              {l.over ? (
                <div className="sm:col-span-4">
                  <p className="text-sm text-warning-700">{t("overPlan", { qty: formatQty(l.over) })}</p>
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
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setLines((ls) => [...ls, { material: null, unitId: "", qty: "", reason: "" }])}
          >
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
              {t("newPurchaseRequest")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
