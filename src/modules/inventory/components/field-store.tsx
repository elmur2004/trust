"use client";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ClipboardList,
  PackageX,
  Truck,
  Undo2,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { QtyText } from "@/components/trust/money-text";
import { PlanBar } from "@/components/trust/plan-bar";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { formatQty } from "@/lib/money";
import { api } from "@/field/device";
import { enqueue } from "@/field/outbox/outbox";
import type { MaterialOption, StoreRow } from "../repo";
import { MovementForm, type FormType, type MovementOutcome } from "./movement-form";

type Project = { id: string; name: string; code: string };
type Store = {
  rows: StoreRow[];
  incoming: { id: string; material: string; qty: string; unit: string; from: string }[];
};
type Party = { id: string; name: string };

const BUTTONS: { type: FormType; key: string; icon: typeof ArrowDownToLine }[] = [
  { type: "RECEIPT", key: "receipt", icon: ArrowDownToLine },
  { type: "ISSUE", key: "issue", icon: ArrowUpFromLine },
  { type: "RETURN_FROM_WORKER", key: "returnFromWorker", icon: Undo2 },
  { type: "WRITE_OFF", key: "writeOff", icon: PackageX },
];

export function FieldStore({ projects }: { projects: Project[] }) {
  const t = useTranslations("fieldStore");
  const tf = t;
  const ts = useTranslations("stock");
  const tc = useTranslations("common");
  const errorText = useErrorText();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [store, setStore] = useState<Store | null>(null);
  const [parties, setParties] = useState<{ suppliers: Party[]; contractors: Party[] }>({
    suppliers: [],
    contractors: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<FormType | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [overConfirm, setOverConfirm] = useState<{ id: string; overQty: string } | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((x) => x + 1);

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    void api<Store>(`/api/v1/field/projects/${projectId}/store`).then((r) => {
      if (!live) return;
      if (r.ok) {
        setStore(r.data);
        setError(null);
      } else setError(errorText(r));
    });
    return () => {
      live = false;
    };
  }, [projectId, tick, errorText]);

  useEffect(() => {
    void api<{ suppliers: Party[]; contractors: Party[] }>("/api/v1/field/parties").then(
      (r) => r.ok && setParties(r.data),
    );
  }, []);

  const search = useCallback(
    async (q: string): Promise<MaterialOption[]> => {
      const r = await api<MaterialOption[]>(
        `/api/v1/field/projects/${projectId}/materials${q ? `?q=${encodeURIComponent(q)}` : ""}`,
      );
      return r.ok ? r.data : [];
    },
    [projectId],
  );

  const confirm = async (id: string, varianceReason?: string) => {
    const r = await api<{ status: string }>(`/api/v1/field/stock/transfers/${id}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ varianceReason: varianceReason ?? null }),
    });
    if (r.ok) {
      toast.success(r.data.status === "POSTED" ? ts("confirmed") : ts("pendingApproval"));
      reload();
      return;
    }
    const over = Array.isArray(r.details) ? (r.details as { overQty?: string }[]).find((d) => d.overQty) : undefined;
    if (over?.overQty && !varianceReason) {
      setOverConfirm({ id, overQty: over.overQty });
      return;
    }
    toast.error(errorText(r));
  };

  if (projects.length === 0)
    return (
      <Card>
        <EmptyState title={t("noProjects")} />
      </Card>
    );

  const current = projects.find((p) => p.id === projectId);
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
              onClick={() => {
                setStore(null);
                setProjectId(p.id);
              }}
              className="min-h-11 shrink-0 rounded-full border border-ink-200 px-4 text-sm text-ink-700 aria-pressed:border-ink-950 aria-pressed:bg-ink-950 aria-pressed:text-cream"
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink-500">{current?.name}</p>
      )}

      <section aria-label={t("actions")} className="phone-pair gap-3 sm:grid-cols-2">
        {BUTTONS.map((b) => (
          <Button
            key={b.type}
            size="lg"
            variant={b.type === "RECEIPT" ? "gold" : "secondary"}
            className="h-20 flex-col gap-1 text-base"
            onClick={() => setOpen(b.type)}
          >
            <b.icon aria-hidden className="size-6" />
            {t(b.key)}
          </Button>
        ))}
        <Button variant="secondary" className="min-h-12" onClick={() => setOpen("RETURN_TO_SUPPLIER")}>
          <Truck aria-hidden className="rtl:-scale-x-100" />
          {t("returnToSupplier")}
        </Button>
        <Button variant="secondary" className="min-h-12" onClick={() => setRequesting(true)}>
          <ClipboardList aria-hidden />
          {t("request")}
        </Button>
      </section>

      <InlineError error={error} />

      {store?.incoming.length ? (
        <Card>
          <h2 className="mb-2 font-medium text-ink-900">{ts("incoming")}</h2>
          <ul className="space-y-3">
            {store.incoming.map((r) => (
              <li key={r.id} className="rounded-xl bg-gold-50 p-3">
                <p className="font-medium text-ink-900">
                  {r.material} · <QtyText value={r.qty} unit={r.unit} />
                </p>
                <p className="text-xs text-ink-500">
                  {ts("from")}: {r.from}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button className="min-h-11 flex-1" onClick={() => confirm(r.id)}>
                    <Check aria-hidden />
                    {ts("confirm")}
                  </Button>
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

      <section aria-labelledby="plan-list">
        <h2 id="plan-list" className="mb-2 text-sm font-medium text-ink-500">
          {t("planList")}
        </h2>
        {!store ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : store.rows.length === 0 ? (
          <Card>
            <EmptyState title={ts("empty")} body={ts("emptyBody")} />
          </Card>
        ) : (
          <ul className="space-y-2">
            {store.rows.map((r) => (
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
      </section>

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{open ? ts(`types.${open}`) : ""}</SheetTitle>
            <SheetDescription>{current?.name}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            {open ? (
              <MovementForm
                key={open}
                projectId={projectId}
                types={[open]}
                big
                searchMaterials={search}
                suppliers={parties.suppliers}
                contractors={parties.contractors}
                offlineOk
                submit={async (p, meta) => {
                  const body = { ...p, capturedAt: new Date().toISOString() };
                  // offline (or the request never reached the server): queue it; the outbox replays it in order
                  const queue = async () => {
                    await enqueue({
                      url: "/api/v1/field/stock/movements",
                      body,
                      label: `${ts(`types.${p.type}`)} — ${meta.materialName} ${formatQty(p.qty)} ${meta.unitName} — ${current?.name ?? ""}`,
                    });
                    return {
                      ok: true as const,
                      data: { movementId: p.clientMutationId, status: "QUEUED", overQty: null },
                    };
                  };
                  if (navigator.onLine === false) return queue();
                  const r = await api<MovementOutcome & { replay: boolean }>("/api/v1/field/stock/movements", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(body),
                  });
                  return !r.ok && r.code === "OFFLINE" ? queue() : r;
                }}
                onDone={(r) => {
                  toast.success(
                    r.status === "QUEUED" ? tf("queued") : r.status === "POSTED" ? ts("posted") : ts("pendingApproval"),
                  );
                  setOpen(null);
                  reload();
                }}
              />
            ) : null}
          </SheetBody>
        </SheetContent>
      </Sheet>

      {overConfirm ? (
        <RejectSheet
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
      {requesting ? (
        <RequestSheet
          projectId={projectId}
          search={search}
          onClose={() => setRequesting(false)}
          onDone={() => {
            toast.success(ts("requested"));
            setRequesting(false);
          }}
        />
      ) : null}
      {rejecting ? (
        <RejectSheet
          title={ts("rejectTransfer")}
          label={ts("rejectReason")}
          onClose={() => setRejecting(null)}
          onSubmit={async (reason) => {
            const r = await api(`/api/v1/field/stock/transfers/${rejecting}/reject`, {
              method: "POST",
              body: JSON.stringify({ reason }),
            });
            if (!r.ok) return errorText(r);
            toast.success(ts("rejected"));
            setRejecting(null);
            reload();
            return null;
          }}
        />
      ) : null}
    </div>
  );
}

function RejectSheet({
  title,
  label,
  note,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  note?: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<string | null>;
}) {
  const ts = useTranslations("stock");
  const tc = useTranslations("common");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{note ?? ts("transferHint")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(await onSubmit(reason));
              setBusy(false);
            }}
          >
            <Field id="rj-reason" label={label}>
              <Textarea
                id="rj-reason"
                rows={3}
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <InlineError error={error} />
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {title}
            </Button>
          </form>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function RequestSheet({
  projectId,
  search,
  onClose,
  onDone,
}: {
  projectId: string;
  search: (q: string) => Promise<MaterialOption[]>;
  onClose: () => void;
  onDone: () => void;
}) {
  const ts = useTranslations("stock");
  const tf = useTranslations("fieldStore");
  const tc = useTranslations("common");
  const errorText = useErrorText();
  const [list, setList] = useState<MaterialOption[]>([]);
  const [materialId, setMaterialId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mutationId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    let live = true;
    void search("").then((r) => live && setList(r));
    return () => {
      live = false;
    };
  }, [search]);
  const material = list.find((m) => m.id === materialId);
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{tf("request")}</SheetTitle>
          <SheetDescription>{ts("overPlanLine")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              const r = await api<{ requestId: string }>("/api/v1/field/purchase-requests", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  projectId,
                  clientMutationId: mutationId,
                  capturedAt: new Date().toISOString(),
                  lines: [{ materialId, qty, unitId, reason: reason || null }],
                }),
              });
              setBusy(false);
              if (r.ok) return onDone();
              const o = Array.isArray(r.details)
                ? (r.details as { overQty?: string }[]).find((d) => d.overQty)
                : undefined;
              if (o?.overQty) setOver(o.overQty);
              setError(errorText(r));
            }}
          >
            <Field id="rq-mat" label={ts("material")}>
              <NativeSelect
                id="rq-mat"
                required
                className="h-12 text-base"
                value={materialId}
                onChange={(e) => {
                  setMaterialId(e.target.value);
                  setUnitId(list.find((m) => m.id === e.target.value)?.units[0]?.id ?? "");
                }}
              >
                <option value="">{ts("chooseMaterial")}</option>
                {list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="phone-pair gap-3 sm:grid-cols-2">
              <Field id="rq-qty" label={ts("qty")}>
                <Input
                  id="rq-qty"
                  required
                  dir="ltr"
                  inputMode="decimal"
                  className="h-12 text-base"
                  value={qty}
                  onChange={(e) => setQty(normalizeNumberInput(e.target.value))}
                />
              </Field>
              <Field id="rq-unit" label={ts("unit")}>
                <NativeSelect
                  id="rq-unit"
                  className="h-12 text-base"
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                >
                  {(material?.units ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            {over ? (
              <Field id="rq-reason" label={ts("lineReason")} hint={ts("overPlan", { qty: formatQty(over) })}>
                <Textarea id="rq-reason" rows={2} required value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            ) : null}
            <InlineError error={error} />
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {tf("request")}
            </Button>
          </form>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
