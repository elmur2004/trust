"use client";
import { Plus, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { setActiveAction } from "@/modules/users/actions";
import { addSalaryAction, createEmployeeAction, updateEmployeeAction, voidSalaryAction } from "../actions";
import type { EmployeeProfileDTO } from "../repo";

const METHODS = ["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"] as const;

type Form = EmployeeProfileDTO["form"];

type Account = { id: string; name: string; username: string; role: string };

function ProfileFields({
  f,
  set,
  schedules,
  accounts,
  withHire,
  linkLocked,
}: {
  f: Form & { hireDate?: string };
  set: (f: Form & { hireDate?: string }) => void;
  schedules: { id: string; name: string }[];
  accounts: Account[];
  withHire?: boolean;
  /** An office account's link: the owner's to change. */
  linkLocked?: boolean;
}) {
  const t = useTranslations("employees");
  const tp = useTranslations("payments.methods");
  const tr = useTranslations("roles");
  return (
    <>
      <Field
        id="em-user"
        label={t("account")}
        hint={linkLocked ? t("linkOwnerOnly") : undefined}
        className="sm:col-span-2"
      >
        <NativeSelect
          id="em-user"
          value={f.userId}
          disabled={linkLocked}
          onChange={(e) => set({ ...f, userId: e.target.value })}
        >
          <option value="">{t("noAccount")}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {tr(a.role)} · {a.username}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="em-name" label={t("name")} className="sm:col-span-2">
        <Input
          id="em-name"
          required
          minLength={3}
          maxLength={120}
          value={f.fullName}
          onChange={(e) => set({ ...f, fullName: e.target.value })}
        />
      </Field>
      <Field id="em-job" label={t("jobTitle")}>
        <Input
          id="em-job"
          maxLength={80}
          value={f.jobTitle}
          onChange={(e) => set({ ...f, jobTitle: e.target.value })}
        />
      </Field>
      <Field id="em-phone" label={t("phone")}>
        <Input
          id="em-phone"
          dir="ltr"
          inputMode="tel"
          maxLength={20}
          value={f.phone}
          onChange={(e) => set({ ...f, phone: e.target.value })}
        />
      </Field>
      <Field id="em-hire" label={t("hireDate")}>
        <DateInput id="em-hire" required value={f.hireDate ?? ""} onValueChange={(v) => set({ ...f, hireDate: v })} />
      </Field>
      {withHire ? null : (
        <Field id="em-end" label={t("endDate")}>
          <DateInput id="em-end" value={f.endDate} onValueChange={(v) => set({ ...f, endDate: v })} />
        </Field>
      )}
      <Field id="em-sched" label={t("schedule")}>
        <NativeSelect id="em-sched" value={f.scheduleId} onChange={(e) => set({ ...f, scheduleId: e.target.value })}>
          <option value="">{t("noSchedule")}</option>
          {schedules.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="em-pay" label={t("paymentMethod")}>
        <NativeSelect
          id="em-pay"
          value={f.paymentMethod}
          onChange={(e) => set({ ...f, paymentMethod: e.target.value as Form["paymentMethod"] })}
        >
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {tp(m)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="em-bank" label={t("bankName")}>
        <Input
          id="em-bank"
          maxLength={80}
          value={f.bankName}
          onChange={(e) => set({ ...f, bankName: e.target.value })}
        />
      </Field>
      <Field id="em-acc" label={t(`accountNo.${f.paymentMethod}`)}>
        <Input
          id="em-acc"
          dir="ltr"
          maxLength={40}
          value={f.bankAccountNo}
          onChange={(e) => set({ ...f, bankAccountNo: e.target.value })}
        />
      </Field>
      <Field id="em-fp" label={t("fingerprintId")}>
        <Input
          id="em-fp"
          dir="ltr"
          maxLength={40}
          value={f.fingerprintId}
          onChange={(e) => set({ ...f, fingerprintId: e.target.value })}
        />
      </Field>
    </>
  );
}

const payload = (f: Form & { hireDate?: string }) => ({
  fullName: f.fullName.trim(),
  jobTitle: f.jobTitle,
  phone: f.phone,
  scheduleId: f.scheduleId || null,
  paymentMethod: f.paymentMethod,
  bankName: f.bankName,
  bankAccountNo: f.bankAccountNo,
  fingerprintId: f.fingerprintId,
  userId: f.userId || null,
});

export function NewEmployeeButton({
  schedules,
  accounts,
  today,
}: {
  schedules: { id: string; name: string }[];
  accounts: Account[];
  today: string;
}) {
  const t = useTranslations("employees");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [open, setOpen] = useState(false);
  const empty: Form & { hireDate: string } = {
    fullName: "",
    jobTitle: "",
    phone: "",
    scheduleId: "",
    paymentMethod: "CASH",
    bankName: "",
    bankAccountNo: "",
    fingerprintId: "",
    endDate: "",
    userId: "",
    hireDate: today,
  };
  const [f, setF] = useState(empty);
  return (
    <>
      <Button onClick={() => (setError(null), setF(empty), setOpen(true))}>
        <Plus aria-hidden />
        {t("new")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("new")}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => createEmployeeAction({ ...payload(f), hireDate: f.hireDate }),
                (r) => (toast.success(t("created")), setOpen(false), router.push(`/hr/employees/${r.employeeId}`)),
                { inline: true },
              );
            }}
          >
            <ProfileFields f={f} set={(x) => setF(x as typeof f)} schedules={schedules} accounts={accounts} withHire />
            <div className="sm:col-span-2">
              <InlineError error={error} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                {t("save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EmployeeProfileForm({
  p,
  canEdit,
  accounts,
}: {
  p: EmployeeProfileDTO;
  canEdit: boolean;
  accounts: Account[];
}) {
  const t = useTranslations("employees");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState<Form & { hireDate?: string }>({ ...p.form, hireDate: p.hireDate });
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            updateEmployeeAction({
              employeeId: p.id,
              ...payload(f),
              hireDate: f.hireDate,
              endDate: f.endDate || null,
            }),
          () => (toast.success(t("saved")), router.refresh()),
          { inline: true },
        );
      }}
    >
      <fieldset disabled={!canEdit} className="contents">
        <ProfileFields
          f={f}
          set={setF}
          schedules={p.schedules}
          accounts={accounts}
          linkLocked={p.account?.linkLocked}
        />
      </fieldset>
      <div className="sm:col-span-2">
        <InlineError error={error} />
      </div>
      {canEdit ? (
        <div className="sm:col-span-2">
          <Button type="submit" loading={pending}>
            {t("save")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

export function AddSalaryButton({ employeeId, today }: { employeeId: string; today: string }) {
  const t = useTranslations("employees");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ base: "", allowances: "0", from: today, note: "" });
  return (
    <>
      <Button variant="secondary" onClick={() => (setError(null), setOpen(true))}>
        <Plus aria-hidden />
        {t("addSalary")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("addSalary")}</DialogTitle>
          <DialogDescription>{t("salaryHistory")}</DialogDescription>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  addSalaryAction({
                    employeeId,
                    baseSalary: normalizeNumberInput(f.base),
                    allowances: normalizeNumberInput(f.allowances) || "0",
                    effectiveFrom: f.from,
                    note: f.note,
                  }),
                () => (toast.success(t("salaryAdded")), setOpen(false), router.refresh()),
                { inline: true },
              );
            }}
          >
            <Field id="sa-base" label={t("base")}>
              <Input
                id="sa-base"
                inputMode="decimal"
                dir="ltr"
                required
                value={f.base}
                onChange={(e) => setF({ ...f, base: e.target.value })}
              />
            </Field>
            <Field id="sa-all" label={t("allowances")}>
              <Input
                id="sa-all"
                inputMode="decimal"
                dir="ltr"
                value={f.allowances}
                onChange={(e) => setF({ ...f, allowances: e.target.value })}
              />
            </Field>
            <Field id="sa-from" label={t("effectiveFrom")}>
              <DateInput id="sa-from" required value={f.from} onValueChange={(v) => setF({ ...f, from: v })} />
            </Field>
            <Field id="sa-note" label={t("salaryNote")}>
              <Input
                id="sa-note"
                maxLength={300}
                value={f.note}
                onChange={(e) => setF({ ...f, note: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-2">
              <InlineError error={error} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                {t("save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Salary history; a row typed by mistake is cancelled with a reason and stays on file as cancelled. */
export function SalaryList({ salaries, canVoid }: { salaries: EmployeeProfileDTO["salaries"]; canVoid: boolean }) {
  const t = useTranslations("employees");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [voiding, setVoiding] = useState<EmployeeProfileDTO["salaries"][number] | null>(null);
  const [reason, setReason] = useState("");
  if (!salaries.length) return <p className="text-sm text-ink-500">{t("noSalary")}</p>;
  return (
    <>
      <ul className="divide-y divide-ink-100">
        {salaries.map((s) => (
          <li key={s.id} className="py-3">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-ink-500">
                {t("effectiveFrom")} <DateText value={s.from} />
                {s.note ? ` · ${s.note}` : ""}
              </p>
              {canVoid && !s.voided ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-11"
                  onClick={() => (setError(null), setReason(""), setVoiding(s))}
                >
                  {t("voidSalary")}
                </Button>
              ) : null}
            </div>
            {s.voided ? (
              <p className="mb-1.5 text-sm text-danger-600">{t("voidedMark", { reason: s.voided.reason })}</p>
            ) : null}
            <SumList className={s.voided ? "gap-y-1 line-through opacity-60" : "gap-y-1"}>
              <SumRow label={t("base")} strong>
                <MoneyText value={s.base} />
              </SumRow>
              <SumRow label={t("allowances")}>
                <MoneyText value={s.allowances} />
              </SumRow>
            </SumList>
          </li>
        ))}
      </ul>
      {voiding ? (
        <Dialog open onOpenChange={(v) => !v && setVoiding(null)}>
          <DialogContent closeLabel={tc("close")}>
            <DialogTitle>{t("voidSalaryTitle")}</DialogTitle>
            <DialogDescription>{t("voidSalaryHint")}</DialogDescription>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () => voidSalaryAction({ salaryId: voiding.id, reason: reason.trim() }),
                  () => (toast.success(t("voided")), setVoiding(null), router.refresh()),
                  { inline: true },
                );
              }}
            >
              <Field id="sv-reason" label={t("voidReason")}>
                <Input
                  id="sv-reason"
                  required
                  minLength={3}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <InlineError error={error} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setVoiding(null)}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" variant="danger" loading={pending}>
                  {t("voidConfirm")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

/** Someone who left and can still sign in: the owner is offered to close the account. */
export function CloseAccountButton({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations("employees");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const close = async () => {
    const ok = await ask({
      title: t("deactivateTitle", { name }),
      body: t("deactivateBody"),
      action: t("deactivate"),
      danger: true,
    });
    if (ok)
      run(
        () => setActiveAction({ userId, active: false, reason: t("deactivateReason") }),
        () => (toast.success(t("deactivated")), router.refresh()),
      );
  };
  return (
    <>
      <Button variant="secondary" loading={pending} onClick={() => void close()}>
        <UserX aria-hidden />
        {t("deactivate")}
      </Button>
      {confirmDialog}
    </>
  );
}
