"use client";
import { Plus, Trash2, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { FileUpload, type Attachment } from "@/components/trust/file-upload";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { D, formatRate } from "@/lib/money";
import { todayCairo } from "@/lib/time";
import {
  addMemberAction,
  assignContractorAction,
  endAssignmentAction,
  recordContractorPaymentAction,
  removeMemberAction,
  voidContractorPaymentAction,
} from "../actions";
import type { ProjectDto } from "../repo";
import { isEnded } from "../status";
import type { ContractorWork } from "../work-repo";
import { ContractorWorkTables } from "./contractor-work";

const MEMBER_ROLE_FOR: Record<string, string> = {
  OWNER: "MANAGER",
  MANAGER: "MANAGER",
  SITE_ENGINEER: "SITE_ENGINEER",
  STOREKEEPER: "STOREKEEPER",
  ACCOUNTANT: "ACCOUNTANT",
  CLIENT: "CLIENT",
};

export function TeamTab({
  p,
  candidates,
  canManage,
}: {
  p: ProjectDto;
  candidates: { id: string; name: string; role: string }[];
  canManage: boolean;
}) {
  const t = useTranslations("projects.team");
  const tr = useTranslations("roles");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [ask, confirmDialog] = useConfirm();
  const free = candidates.filter((c) => !p.members.some((m) => m.userId === c.id));
  const picked = candidates.find((c) => c.id === userId);
  return (
    <Card className="overflow-clip p-0 md:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="font-medium text-ink-900">{t("title")}</h2>
        {canManage && !isEnded(p.status) ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <UserPlus aria-hidden />
            {t("add")}
          </Button>
        ) : null}
      </div>
      {p.members.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <Table stack caption={t("title")}>
          <THead>
            <tr>
              <Th>{tc("name")}</Th>
              <Th>{t("role")}</Th>
              <Th>{tc("phone")}</Th>
              {canManage ? (
                <Th>
                  <span className="sr-only">{t("remove")}</span>
                </Th>
              ) : null}
            </tr>
          </THead>
          <TBody>
            {p.members.map((m) => (
              <Tr key={m.userId}>
                <Td className="font-medium text-ink-900" lead>
                  {m.name}
                </Td>
                <Td label={t("role")}>{t(`roles.${m.role}`)}</Td>
                <Td label={tc("phone")}>{m.phone ? <bdi dir="ltr">{m.phone}</bdi> : "—"}</Td>
                {canManage ? (
                  <Td corner>
                    <Button
                      size="icon"
                      variant="quiet-danger"
                      aria-label={`${t("remove")}: ${m.name}`}
                      onClick={async () => {
                        const ok = await ask({
                          title: t("removeConfirm", { name: m.name }),
                          action: t("remove"),
                          danger: true,
                        });
                        if (!ok) return;
                        run(
                          () => removeMemberAction({ projectId: p.id, userId: m.userId }),
                          () => router.refresh(),
                        );
                      }}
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
      {confirmDialog}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("add")}</DialogTitle>
          <DialogDescription>{t("addDescription")}</DialogDescription>
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!picked) return;
              run(
                () =>
                  addMemberAction({
                    projectId: p.id,
                    userId: picked.id,
                    role: MEMBER_ROLE_FOR[picked.role] as "SITE_ENGINEER",
                  }),
                () => {
                  setOpen(false);
                  setUserId("");
                  router.refresh();
                },
                { inline: true },
              );
            }}
          >
            <Field
              id="tm-user"
              label={t("person")}
              hint={picked ? t(`roles.${MEMBER_ROLE_FOR[picked.role]}`) : undefined}
            >
              <NativeSelect id="tm-user" required value={userId} onChange={(e) => setUserId(e.target.value)}>
                <option value="">—</option>
                {free.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {tr(c.role)}
                  </option>
                ))}
              </NativeSelect>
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
    </Card>
  );
}

type Assignments = {
  id: string;
  contractor: { id: string; name: string; phone: string | null };
  trade: string;
  basis: string;
  agreedRate: string | null;
  agreedTotal: string | null;
  retentionPct: string | null;
  startedAt: string | null;
  endedAt: string | null;
  note: string | null;
  paid: string | null;
}[];
type Payments = {
  id: string;
  contractor: string;
  amount: string;
  method: string;
  paidAt: string;
  note: string | null;
  voided: boolean;
  voidReason: string | null;
  receipt: { id: string; image: boolean } | null;
}[];

export function ContractorsTab({
  projectId,
  data,
  options,
  canAssign,
  canPay,
  closed,
  showPaid,
}: {
  projectId: string;
  data: { assignments: Assignments; payments: Payments; work: ContractorWork };
  options: { id: string; name: string; trades: string[] }[];
  canAssign: boolean;
  canPay: boolean;
  closed: boolean;
  showPaid: boolean;
}) {
  const t = useTranslations("projects.contractors");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [dlg, setDlg] = useState<"assign" | "pay" | null>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const today = todayCairo();
  return (
    <div className="space-y-4">
      <Card className="overflow-clip p-0 md:p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h2 className="font-medium text-ink-900">{t("title")}</h2>
          {canAssign && !closed ? (
            <Button size="sm" onClick={() => setDlg("assign")}>
              <Plus aria-hidden />
              {t("assign")}
            </Button>
          ) : null}
        </div>
        {data.assignments.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("contractor")}</Th>
                <Th>{t("trade")}</Th>
                <Th>{t("basis")}</Th>
                <Th numeric>{t("rate")}</Th>
                <Th>{t("startedAt")}</Th>
                <Th>{t("endedAt")}</Th>
                {showPaid ? <Th numeric>{t("paid")}</Th> : null}
                {canAssign ? (
                  <Th>
                    <span className="sr-only">{t("end")}</span>
                  </Th>
                ) : null}
              </tr>
            </THead>
            <TBody>
              {data.assignments.map((a) => (
                <Tr key={a.id}>
                  <Td className="font-medium text-ink-900" lead>
                    {a.contractor.name}
                  </Td>
                  <Td label={t("trade")}>{a.trade}</Td>
                  <Td label={t("basis")}>{t(`bases.${a.basis}`)}</Td>
                  <Td numeric className="tabular" label={t("rate")}>
                    {a.agreedTotal ? (
                      <MoneyText value={a.agreedTotal} />
                    ) : a.agreedRate ? (
                      <bdi dir="ltr">{formatRate(a.agreedRate)}</bdi>
                    ) : (
                      "—"
                    )}
                    {D(a.retentionPct ?? "0").gt(0) ? (
                      <span className="block text-xs text-ink-500">{t("retentionOf", { pct: a.retentionPct! })}</span>
                    ) : null}
                  </Td>
                  <Td className="tabular" label={t("startedAt")}>
                    <DateText value={a.startedAt} />
                  </Td>
                  <Td className="tabular" label={t("endedAt")}>
                    <DateText value={a.endedAt} />
                  </Td>
                  {showPaid ? (
                    <Td numeric label={t("paid")}>
                      <MoneyText value={a.paid ?? "0"} />
                    </Td>
                  ) : null}
                  {canAssign ? (
                    <Td>
                      {!a.endedAt ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${t("end")}: ${a.contractor.name}`}
                          loading={pending && ending === a.id}
                          onClick={() => {
                            setEnding(a.id);
                            run(
                              () => endAssignmentAction({ assignmentId: a.id, endedAt: today, projectId }),
                              () => router.refresh(),
                            );
                          }}
                        >
                          {t("end")}
                        </Button>
                      ) : null}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <ContractorWorkTables work={data.work} />

      {canPay || data.payments.length ? (
        <Card className="overflow-clip p-0 md:p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <h2 className="font-medium text-ink-900">{t("payments")}</h2>
            {canPay && !closed && data.assignments.length ? (
              <Button size="sm" variant="tonal" onClick={() => setDlg("pay")}>
                <Plus aria-hidden />
                {t("recordPayment")}
              </Button>
            ) : null}
          </div>
          {data.payments.length === 0 ? (
            <EmptyState title={t("noPayments")} />
          ) : (
            <Table stack caption={t("payments")}>
              <THead>
                <tr>
                  <Th>{t("paidAt")}</Th>
                  <Th>{t("contractor")}</Th>
                  <Th>{t("method")}</Th>
                  <Th numeric>{t("amount")}</Th>
                  <Th>{t("note")}</Th>
                  <Th>{t("receipt")}</Th>
                  {canPay ? (
                    <Th>
                      <span className="sr-only">{t("void")}</span>
                    </Th>
                  ) : null}
                </tr>
              </THead>
              <TBody>
                {data.payments.map((p) => (
                  <Tr key={p.id} className={p.voided ? "opacity-60" : undefined}>
                    <Td className="tabular" lead>
                      <DateText value={p.paidAt} />
                    </Td>
                    <Td label={t("contractor")}>{p.contractor}</Td>
                    <Td label={t("method")}>{t(`methods.${p.method}`)}</Td>
                    <Td numeric label={t("amount")}>
                      <MoneyText value={p.amount} className={p.voided ? "line-through" : undefined} />
                    </Td>
                    <Td className="text-sm" label={t("note")}>
                      {p.voided ? (
                        <StatusChip tone="neutral">
                          {t("voided")}: {p.voidReason}
                        </StatusChip>
                      ) : (
                        (p.note ?? "—")
                      )}
                    </Td>
                    <Td label={t("receipt")}>
                      {p.receipt ? (
                        <a
                          href={`/api/media/${p.receipt.id}`}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`${t("openReceipt")}: ${p.contractor}`}
                          className="inline-flex min-h-11 min-w-11 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-gold-500"
                        >
                          {p.receipt.image ? (
                            // eslint-disable-next-line @next/next/no-img-element -- authenticated media route
                            <img
                              src={`/api/media/${p.receipt.id}?thumb=1`}
                              alt=""
                              className="size-11 rounded-lg object-cover"
                            />
                          ) : (
                            <span className="underline underline-offset-4">{t("openReceipt")}</span>
                          )}
                        </a>
                      ) : (
                        "—"
                      )}
                    </Td>
                    {canPay ? (
                      <Td>
                        {!p.voided ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`${t("void")}: ${p.contractor}`}
                            onClick={() => setVoiding(p.id)}
                          >
                            {t("void")}
                          </Button>
                        ) : null}
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      ) : null}

      {dlg === "assign" ? <AssignDialog projectId={projectId} options={options} onClose={() => setDlg(null)} /> : null}
      {dlg === "pay" ? (
        <PayDialog
          projectId={projectId}
          contractors={[...new Map(data.assignments.map((a) => [a.contractor.id, a.contractor])).values()]}
          onClose={() => setDlg(null)}
        />
      ) : null}
      {voiding ? <VoidDialog projectId={projectId} paymentId={voiding} onClose={() => setVoiding(null)} /> : null}
    </div>
  );
}

function AssignDialog({
  projectId,
  options,
  onClose,
}: {
  projectId: string;
  options: { id: string; name: string; trades: string[] }[];
  onClose: () => void;
}) {
  const t = useTranslations("projects.contractors");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState({
    contractorId: "",
    trade: "",
    basis: "PER_UNIT",
    agreedRate: "",
    agreedTotal: "",
    retentionPct: "",
    startedAt: "",
    note: "",
  });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("assign")}</DialogTitle>
        <DialogDescription>{t("assignDescription")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                assignContractorAction({
                  projectId,
                  contractorId: f.contractorId,
                  trade: f.trade,
                  basis: f.basis as "PER_UNIT",
                  agreedRate: f.basis === "LUMPSUM" ? null : f.agreedRate,
                  agreedTotal: f.basis === "LUMPSUM" ? f.agreedTotal : null,
                  retentionPct: f.basis === "PER_UNIT" ? f.retentionPct : "",
                  startedAt: f.startedAt || null,
                  note: f.note || null,
                }),
              () => {
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="as-c" label={t("contractor")}>
            <NativeSelect
              id="as-c"
              required
              value={f.contractorId}
              onChange={(e) => {
                const c = options.find((o) => o.id === e.target.value);
                setF({ ...f, contractorId: e.target.value, trade: f.trade || (c?.trades[0] ?? "") });
              }}
            >
              <option value="">—</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="phone-pair gap-3 sm:grid-cols-2">
            <Field id="as-trade" label={t("trade")}>
              <Input
                id="as-trade"
                required
                minLength={2}
                value={f.trade}
                onChange={(e) => setF({ ...f, trade: e.target.value })}
              />
            </Field>
            <Field id="as-basis" label={t("basis")}>
              <NativeSelect id="as-basis" value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value })}>
                {(["PER_UNIT", "DAILY", "LUMPSUM"] as const).map((b) => (
                  <option key={b} value={b}>
                    {t(`bases.${b}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          {f.basis === "LUMPSUM" ? (
            <Field id="as-total" label={t("agreedTotal")}>
              <Input
                id="as-total"
                required
                dir="ltr"
                inputMode="decimal"
                value={f.agreedTotal}
                onChange={(e) => setF({ ...f, agreedTotal: normalizeNumberInput(e.target.value) })}
              />
            </Field>
          ) : (
            <Field id="as-rate" label={t("rate")}>
              <Input
                id="as-rate"
                required
                dir="ltr"
                inputMode="decimal"
                value={f.agreedRate}
                onChange={(e) => setF({ ...f, agreedRate: normalizeNumberInput(e.target.value) })}
              />
            </Field>
          )}
          {/* only work paid by the unit has an account here for it to come off */}
          {f.basis === "PER_UNIT" ? (
            <Field id="as-retention" label={t("retention")} hint={t("retentionHint")}>
              <Input
                id="as-retention"
                dir="ltr"
                inputMode="decimal"
                value={f.retentionPct}
                onChange={(e) => setF({ ...f, retentionPct: normalizeNumberInput(e.target.value) })}
              />
            </Field>
          ) : null}
          <Field id="as-start" label={t("startedAt")}>
            <DateInput id="as-start" value={f.startedAt} onValueChange={(v) => setF({ ...f, startedAt: v })} />
          </Field>
          <Field id="as-note" label={t("note")}>
            <Textarea
              id="as-note"
              rows={2}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
              maxLength={500}
            />
          </Field>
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

function PayDialog({
  projectId,
  contractors,
  onClose,
}: {
  projectId: string;
  contractors: { id: string; name: string }[];
  onClose: () => void;
}) {
  const t = useTranslations("projects.contractors");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState({
    contractorId: contractors[0]?.id ?? "",
    amount: "",
    method: "CASH",
    paidAt: todayCairo(),
    note: "",
  });
  const [cmid] = useState(() => crypto.randomUUID()); // one per dialog: a double submit records once
  const [receipt, setReceipt] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("recordPayment")}</DialogTitle>
        <DialogDescription>{t("payDescription")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                recordContractorPaymentAction({
                  projectId,
                  contractorId: f.contractorId,
                  amount: f.amount,
                  method: f.method as "CASH",
                  paidAt: f.paidAt,
                  note: f.note || null,
                  receiptAssetId: receipt[0]?.id ?? null,
                  clientMutationId: cmid,
                }),
              () => {
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="py-c" label={t("contractor")}>
            <NativeSelect
              id="py-c"
              required
              value={f.contractorId}
              onChange={(e) => setF({ ...f, contractorId: e.target.value })}
            >
              {contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="phone-pair gap-3 sm:grid-cols-2">
            <Field id="py-amount" label={t("amount")}>
              <Input
                id="py-amount"
                required
                dir="ltr"
                inputMode="decimal"
                value={f.amount}
                onChange={(e) => setF({ ...f, amount: normalizeNumberInput(e.target.value) })}
              />
            </Field>
            <Field id="py-method" label={t("method")}>
              <NativeSelect id="py-method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
                {(["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"] as const).map((m) => (
                  <option key={m} value={m}>
                    {t(`methods.${m}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field id="py-date" label={t("paidAt")}>
            <DateInput id="py-date" required value={f.paidAt} onValueChange={(v) => setF({ ...f, paidAt: v })} />
          </Field>
          <Field id="py-note" label={t("note")}>
            <Input id="py-note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
          </Field>
          <FileUpload
            label={t("receipt")}
            hint={f.method === "CASH" ? t("receiptOptional") : t("receiptRequired")}
            required={f.method !== "CASH"}
            kind="RECEIPT"
            documents
            value={receipt}
            onChange={setReceipt}
            onBusy={setUploading}
          />
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending} disabled={uploading}>
              {tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VoidDialog({ projectId, paymentId, onClose }: { projectId: string; paymentId: string; onClose: () => void }) {
  const t = useTranslations("projects.contractors");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("void")}</DialogTitle>
        <DialogDescription>{t("voidDescription")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => voidContractorPaymentAction({ projectId, paymentId, reason }),
              () => {
                toast.success(t("voided"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="vd-reason" label={t("voidReason")}>
            <Textarea
              id="vd-reason"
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
            <Button type="submit" loading={pending}>
              {t("void")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
