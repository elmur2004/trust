"use client";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { addSalaryAction, createEmployeeAction, updateEmployeeAction } from "../actions";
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
}: {
  f: Form & { hireDate?: string };
  set: (f: Form & { hireDate?: string }) => void;
  schedules: { id: string; name: string }[];
  accounts: Account[];
  withHire?: boolean;
}) {
  const t = useTranslations("employees");
  const tp = useTranslations("payments.methods");
  const tr = useTranslations("roles");
  return (
    <>
      <Field id="em-user" label={t("account")} className="sm:col-span-2">
        <NativeSelect id="em-user" value={f.userId} onChange={(e) => set({ ...f, userId: e.target.value })}>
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
      {withHire ? (
        <Field id="em-hire" label={t("hireDate")}>
          <Input
            id="em-hire"
            type="date"
            dir="ltr"
            required
            value={f.hireDate ?? ""}
            onChange={(e) => set({ ...f, hireDate: e.target.value })}
          />
        </Field>
      ) : (
        <Field id="em-end" label={t("endDate")}>
          <Input
            id="em-end"
            type="date"
            dir="ltr"
            value={f.endDate}
            onChange={(e) => set({ ...f, endDate: e.target.value })}
          />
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
      <Field id="em-acc" label={t("bankAccountNo")}>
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
  const [f, setF] = useState(p.form);
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => updateEmployeeAction({ employeeId: p.id, ...payload(f), endDate: f.endDate || null }),
          () => (toast.success(t("saved")), router.refresh()),
          { inline: true },
        );
      }}
    >
      <fieldset disabled={!canEdit} className="contents">
        <ProfileFields f={f} set={setF} schedules={p.schedules} accounts={accounts} />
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
              <Input
                id="sa-from"
                type="date"
                dir="ltr"
                required
                value={f.from}
                onChange={(e) => setF({ ...f, from: e.target.value })}
              />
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
