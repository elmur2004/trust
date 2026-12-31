"use client";
import { Pencil, Plus, Send, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { MoreMenu } from "@/components/trust/more-menu";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { formatPct, formatQty, formatRate } from "@/lib/money";
import {
  addChangeOrderLineAction,
  changeOrderDecisionAction,
  changeOrderStepAction,
  createChangeOrderAction,
  deleteChangeOrderLineAction,
  searchCatalogItemsAction,
  updateChangeOrderHeaderAction,
  updateChangeOrderLineAction,
} from "../actions";
import type { ChangeOrderDto } from "../work-repo";
import { ChangeOrderStatusChip } from "./status";

export function ChangeOrdersList({
  projectId,
  rows,
  canManage,
  closed,
}: {
  projectId: string;
  rows: { id: string; number: string; title: string; status: string; total: string; createdAt: string }[];
  canManage: boolean;
  closed: boolean;
}) {
  const t = useTranslations("changeOrders");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium text-ink-900">{t("title")}</h2>
        {canManage && !closed ? (
          <Button onClick={() => setOpen(true)}>
            <Plus aria-hidden />
            {t("new")}
          </Button>
        ) : null}
      </div>
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <EmptyState title={t("empty")} body={t("emptyBody")} />
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("number")}</Th>
                <Th>{t("titleLabel")}</Th>
                <Th>{tc("date")}</Th>
                <Th>{t("statusLabel")}</Th>
                <Th numeric>{t("total")}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td lead>
                    <RowLink href={`/projects/${projectId}/change-orders/${r.id}`}>
                      <bdi dir="ltr">{r.number}</bdi>
                    </RowLink>
                  </Td>
                  <Td label={t("titleLabel")}>{r.title}</Td>
                  <Td className="tabular" label={tc("date")}>
                    <DateText value={r.createdAt} />
                  </Td>
                  <Td label={t("statusLabel")}>
                    <ChangeOrderStatusChip status={r.status} />
                  </Td>
                  <Td numeric label={t("total")}>
                    <MoneyText value={r.total} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("new")}</DialogTitle>
          <DialogDescription>{t("newDescription")}</DialogDescription>
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => createChangeOrderAction({ projectId, title, reason: reason || null }),
                (r) => {
                  setOpen(false);
                  router.push(`/projects/${projectId}/change-orders/${r.changeOrderId}`);
                },
                { inline: true },
              );
            }}
          >
            <Field id="co-title" label={t("titleLabel")}>
              <Input
                id="co-title"
                required
                minLength={2}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field id="co-reason" label={t("reasonLabel")}>
              <Textarea
                id="co-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={1000}
              />
            </Field>
            <InlineError error={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                {tc("add")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ChangeOrderEditor({
  co,
  estimateLines,
}: {
  co: ChangeOrderDto;
  estimateLines: { id: string; label: string; qty: string; unit: string }[];
}) {
  const t = useTranslations("changeOrders");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [editing, setEditing] = useState<ChangeOrderDto["lines"][number] | null>(null);
  const [ask, confirmDialog] = useConfirm();
  const draft = co.status === "DRAFT" && co.canEdit;
  // the header as typed; what differs from the saved one is saved before the client gets it
  const saved = { title: co.title, reason: co.reason ?? "", supervisionPct: co.supervisionPct };
  const [header, setHeader] = useState(saved);
  const [headerSeen, setHeaderSeen] = useState(saved);
  if (JSON.stringify(headerSeen) !== JSON.stringify(saved)) {
    setHeaderSeen(saved);
    setHeader(saved);
  }
  const headerForm = useActionRunner();
  const saveHeader = () =>
    updateChangeOrderHeaderAction({
      changeOrderId: co.id,
      projectId: co.projectId,
      title: header.title,
      reason: header.reason || null,
      supervisionPct: header.supervisionPct,
    });
  const step = (s: "submit" | "withdraw" | "cancel" | "delete", msg?: string) =>
    run(
      async () => {
        if (s === "submit" && draft && JSON.stringify(header) !== JSON.stringify(saved)) {
          const r = await saveHeader();
          if (!r.ok) return r; // shown as the error; nothing is submitted
        }
        return changeOrderStepAction({ changeOrderId: co.id, projectId: co.projectId, step: s });
      },
      () => {
        if (msg) toast.success(msg);
        if (s === "delete") router.push(`/projects/${co.projectId}/change-orders`);
        else router.refresh();
      },
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-ink-500">
            <Link href={`/projects/${co.projectId}/change-orders`} className="tap-area hover:underline">
              {t("back")}
            </Link>
          </p>
          <h2 className="mt-1 flex flex-wrap items-center gap-2 font-display text-xl text-ink-900">
            <bdi dir="ltr">{co.number}</bdi> — {co.title}
            <ChangeOrderStatusChip status={co.status} />
          </h2>
          {co.reason ? <p className="mt-1 text-sm text-ink-500">{co.reason}</p> : null}
          {co.rejectReason ? <p className="mt-1 text-sm text-danger-600">{co.rejectReason}</p> : null}
        </div>
        {co.canEdit ? (
          <div className="flex flex-wrap gap-2">
            {draft ? (
              <>
                <Button
                  onClick={() => step("submit", t("submitted"))}
                  loading={pending}
                  disabled={co.lines.length === 0}
                >
                  <Send aria-hidden className="rtl:-scale-x-100" />
                  {t("submit")}
                </Button>
                <MoreMenu
                  items={[
                    {
                      label: t("delete"),
                      icon: <Trash2 aria-hidden />,
                      danger: true,
                      onSelect: async () => {
                        const ok = await ask({
                          title: t("deleteConfirm", { number: co.number }),
                          action: t("delete"),
                          danger: true,
                        });
                        if (ok) step("delete");
                      },
                    },
                  ]}
                />
              </>
            ) : null}
            {co.status === "PENDING_CLIENT" ? (
              <>
                <Button variant="secondary" onClick={() => step("withdraw")} loading={pending}>
                  <Undo2 aria-hidden className="rtl:-scale-x-100" />
                  {t("withdraw")}
                </Button>
                <Button onClick={() => setDeciding(true)}>{t("decision")}</Button>
                <MoreMenu
                  items={[
                    {
                      label: t("cancel"),
                      icon: <X aria-hidden />,
                      danger: true,
                      onSelect: async () => {
                        const ok = await ask({
                          title: t("cancelConfirm", { number: co.number }),
                          body: t("cancelConfirmBody"),
                          action: t("cancel"),
                          danger: true,
                        });
                        if (ok) step("cancel");
                      },
                    },
                  ]}
                />
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {confirmDialog}
      {draft ? (
        <HeaderForm
          value={header}
          onChange={setHeader}
          pending={headerForm.pending}
          error={headerForm.error}
          onSubmit={() =>
            headerForm.run(
              saveHeader,
              () => {
                toast.success(t("saved"));
                router.refresh();
              },
              { inline: true },
            )
          }
        />
      ) : null}

      <Card className="overflow-clip p-0 md:p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h3 className="font-medium text-ink-900">{t("lines")}</h3>
          {draft ? (
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              {t("addLine")}
            </Button>
          ) : null}
        </div>
        {co.lines.length === 0 ? (
          <EmptyState title={t("emptyLines")} />
        ) : (
          <Table stack caption={t("lines")}>
            <THead>
              <tr>
                <Th>{t("description")}</Th>
                <Th>{t("source")}</Th>
                <Th numeric>{t("qtyDelta")}</Th>
                <Th numeric>{t("unitPrice")}</Th>
                <Th numeric>{t("lineTotal")}</Th>
                {draft ? (
                  <Th>
                    <span className="sr-only">{tc("edit")}</span>
                  </Th>
                ) : null}
              </tr>
            </THead>
            <TBody>
              {co.lines.map((l) => (
                <Tr key={l.id}>
                  <Td lead>{l.descriptionAr}</Td>
                  <Td className="text-sm text-ink-500" label={t("source")}>
                    {t(`sources.${l.source}`)}
                  </Td>
                  <Td numeric label={t("qtyDelta")}>
                    <QtyText value={l.qtyDelta} unit={l.unit} />
                  </Td>
                  <Td numeric className="tabular" label={t("unitPrice")}>
                    <bdi dir="ltr">{formatRate(l.unitPrice)}</bdi>
                  </Td>
                  <Td numeric label={t("lineTotal")}>
                    <MoneyText value={l.lineTotal} />
                  </Td>
                  {draft ? (
                    <Td className="whitespace-nowrap">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`${tc("edit")}: ${l.descriptionAr}`}
                        onClick={() => setEditing(l)}
                      >
                        <Pencil aria-hidden />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`${tc("remove")}: ${l.descriptionAr}`}
                        onClick={() =>
                          run(
                            () =>
                              deleteChangeOrderLineAction({
                                lineId: l.id,
                                projectId: co.projectId,
                                changeOrderId: co.id,
                              }),
                            () => router.refresh(),
                          )
                        }
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <dl className="space-y-1 border-t border-ink-100 px-5 py-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-500">{t("subtotal")}</dt>
            <dd>
              <MoneyText value={co.subtotal} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-500">{t("supervision", { pct: formatPct(co.supervisionPct).replace("%", "") })}</dt>
            <dd>
              <MoneyText value={co.supervisionAmount} />
            </dd>
          </div>
          <div className="flex justify-between font-medium text-ink-900">
            <dt>{t("total")}</dt>
            <dd>
              <MoneyText value={co.total} />
            </dd>
          </div>
        </dl>
      </Card>

      <Card>
        <h3 className="mb-2 font-medium text-ink-900">{t("planDelta")}</h3>
        {co.planDelta.length === 0 ? (
          <p className="text-sm text-ink-500">{t("planDeltaEmpty")}</p>
        ) : (
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {co.planDelta.map((d) => (
              <li key={d.materialId} className="flex justify-between gap-2">
                <span>{d.name}</span>
                <QtyText
                  value={d.delta}
                  unit={d.unit}
                  className={d.delta.startsWith("-") ? "text-danger-600" : "text-success-600"}
                />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {adding ? <AddLineDialog co={co} estimateLines={estimateLines} onClose={() => setAdding(false)} /> : null}
      {editing ? <EditLineDialog co={co} line={editing} onClose={() => setEditing(null)} /> : null}
      {deciding ? <DecisionDialog co={co} onClose={() => setDeciding(false)} /> : null}
    </div>
  );
}

function HeaderForm({
  value: f,
  onChange: setF,
  pending,
  error,
  onSubmit,
}: {
  value: { title: string; reason: string; supervisionPct: string };
  onChange: (next: { title: string; reason: string; supervisionPct: string }) => void;
  pending: boolean;
  error: string | null;
  onSubmit: () => void;
}) {
  const t = useTranslations("changeOrders");
  const tc = useTranslations("common");
  return (
    <Card>
      <form
        className="grid gap-3 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <Field id="coh-title" label={t("titleLabel")} className="sm:col-span-2">
          <Input
            id="coh-title"
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
            required
            minLength={2}
            maxLength={200}
          />
        </Field>
        <Field id="coh-pct" label={t("supervisionPct")}>
          <Input
            id="coh-pct"
            dir="ltr"
            inputMode="decimal"
            value={f.supervisionPct}
            onChange={(e) => setF({ ...f, supervisionPct: normalizeNumberInput(e.target.value) })}
          />
        </Field>
        <div className="flex items-end">
          <Button type="submit" variant="secondary" loading={pending} className="w-full">
            {tc("save")}
          </Button>
        </div>
        <Field id="coh-reason" label={t("reasonLabel")} className="sm:col-span-4">
          <Textarea
            id="coh-reason"
            rows={2}
            value={f.reason}
            onChange={(e) => setF({ ...f, reason: e.target.value })}
            maxLength={1000}
          />
        </Field>
        <div className="sm:col-span-4">
          <InlineError error={error} />
        </div>
      </form>
    </Card>
  );
}

function AddLineDialog({
  co,
  estimateLines,
  onClose,
}: {
  co: ChangeOrderDto;
  estimateLines: { id: string; label: string; qty: string; unit: string }[];
  onClose: () => void;
}) {
  const t = useTranslations("changeOrders");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [source, setSource] = useState<"catalog" | "estimate" | "free">("catalog");
  const [item, setItem] = useState<ComboOption | null>(null);
  const [lineId, setLineId] = useState("");
  const [description, setDescription] = useState("");
  const [unitCode, setUnitCode] = useState("");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("addLine")}</DialogTitle>
        <DialogDescription>{t("addLineDescription")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                addChangeOrderLineAction({
                  changeOrderId: co.id,
                  projectId: co.projectId,
                  catalogItemId: source === "catalog" ? (item?.id ?? null) : null,
                  estimateLineId: source === "estimate" ? lineId || null : null,
                  descriptionAr: source === "free" ? description : null,
                  unitCode: source === "free" ? unitCode : null,
                  qtyDelta: qty,
                  unitPrice: price || null,
                }),
              () => {
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="cl-source" label={t("source")}>
            <NativeSelect id="cl-source" value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
              <option value="catalog">{t("sources.catalog")}</option>
              {estimateLines.length ? <option value="estimate">{t("sources.estimate")}</option> : null}
              <option value="free">{t("sources.free")}</option>
            </NativeSelect>
          </Field>
          {source === "catalog" ? (
            <div className="space-y-1.5">
              <label htmlFor="cl-item" className="text-sm font-medium text-ink-700">
                {t("item")}
              </label>
              <Combobox<ComboOption>
                id="cl-item"
                value={item}
                onChange={setItem}
                search={async (q) => {
                  const r = await searchCatalogItemsAction({ q });
                  return r.ok ? r.data.map((x) => ({ id: x.id, label: x.label, hint: x.unit })) : [];
                }}
                placeholder={tc("search")}
                emptyText={tc("noResults")}
                loadingText={tc("searching")}
                clearLabel={tc("clear")}
              />
            </div>
          ) : null}
          {source === "estimate" ? (
            <Field id="cl-line" label={t("estimateLine")}>
              <NativeSelect id="cl-line" required value={lineId} onChange={(e) => setLineId(e.target.value)}>
                <option value="">—</option>
                {estimateLines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label} ({formatQty(l.qty)})
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          {source === "free" ? (
            <div className="grid grid-cols-3 gap-3">
              <Field id="cl-desc" label={t("description")} className="col-span-2">
                <Input
                  id="cl-desc"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={300}
                />
              </Field>
              <Field id="cl-unit" label={t("unit")}>
                <Input
                  id="cl-unit"
                  required
                  dir="auto"
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  maxLength={20}
                />
              </Field>
            </div>
          ) : null}
          <div className="phone-pair gap-3 sm:grid-cols-2">
            <Field id="cl-qty" label={t("qtyDelta")}>
              <Input
                id="cl-qty"
                required
                dir="ltr"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(normalizeNumberInput(e.target.value))}
              />
            </Field>
            <Field id="cl-price" label={t("unitPrice")} hint={source === "free" ? undefined : t("unitPriceHint")}>
              <Input
                id="cl-price"
                dir="ltr"
                inputMode="decimal"
                required={source === "free"}
                value={price}
                onChange={(e) => setPrice(normalizeNumberInput(e.target.value))}
              />
            </Field>
          </div>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {tc("add")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditLineDialog({
  co,
  line,
  onClose,
}: {
  co: ChangeOrderDto;
  line: ChangeOrderDto["lines"][number];
  onClose: () => void;
}) {
  const t = useTranslations("changeOrders");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [qty, setQty] = useState(line.qtyDelta);
  const [price, setPrice] = useState(line.unitPrice);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("editLine")}</DialogTitle>
        <DialogDescription>{line.descriptionAr}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                updateChangeOrderLineAction({
                  lineId: line.id,
                  changeOrderId: co.id,
                  projectId: co.projectId,
                  qtyDelta: qty,
                  unitPrice: price || null,
                }),
              () => {
                toast.success(t("saved"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <div className="phone-pair gap-3 sm:grid-cols-2">
            <Field id="el-qty" label={t("qtyDelta")}>
              <Input
                id="el-qty"
                required
                dir="ltr"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(normalizeNumberInput(e.target.value))}
              />
            </Field>
            <Field id="el-price" label={t("unitPrice")}>
              <Input
                id="el-price"
                required
                dir="ltr"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(normalizeNumberInput(e.target.value))}
              />
            </Field>
          </div>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DecisionDialog({ co, onClose }: { co: ChangeOrderDto; onClose: () => void }) {
  const t = useTranslations("changeOrders");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("decisionTitle")}</DialogTitle>
        <DialogDescription>{t("decisionHint")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                changeOrderDecisionAction({
                  changeOrderId: co.id,
                  projectId: co.projectId,
                  decision,
                  rejectReason: decision === "REJECTED" ? reason : null,
                }),
              () => {
                toast.success(t("decided"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <fieldset className="flex gap-2">
            <legend className="sr-only">{t("decisionTitle")}</legend>
            {(["APPROVED", "REJECTED"] as const).map((d) => (
              <label
                key={d}
                className="flex flex-1 cursor-pointer items-center justify-center rounded-xl border border-ink-200 px-3 py-2 text-sm has-[:checked]:border-ink-950 has-[:checked]:bg-ink-100 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold-500"
              >
                <input
                  type="radio"
                  name="decision"
                  className="sr-only"
                  checked={decision === d}
                  onChange={() => setDecision(d)}
                />
                {d === "APPROVED" ? t("approve") : t("reject")}
              </label>
            ))}
          </fieldset>
          {decision === "REJECTED" ? (
            <Field id="cd-reason" label={t("rejectReason")}>
              <Textarea
                id="cd-reason"
                rows={3}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={1000}
              />
            </Field>
          ) : null}
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {decision === "REJECTED" ? tc("recordRejected") : tc("recordAccepted")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
