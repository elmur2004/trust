"use client";
/** The owner's policy editor: one form over the closed rule set; saving creates a new version. */
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { savePolicyAction } from "../actions";
import type { PolicyRule, PolicyRules } from "../policy";

type Tier = { overMinutes: number; days: string };
type Late = Extract<PolicyRule, { kind: "LATE_TIER" }>;
type Early = Extract<PolicyRule, { kind: "EARLY_LEAVE" }>;
type Incentive = Extract<PolicyRule, { kind: "FIXED_INCENTIVE" }>;

const pick = <K extends PolicyRule["kind"]>(rules: PolicyRules, kind: K) =>
  rules.find((r) => r.kind === kind) as Extract<PolicyRule, { kind: K }> | undefined;

export function PolicyEditor({
  rules,
  daysPerMonth,
  canEdit,
}: {
  rules: PolicyRules;
  daysPerMonth: number;
  canEdit: boolean;
}) {
  const t = useTranslations("policy");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [days, setDays] = useState(String(daysPerMonth));
  const [late, setLate] = useState<Late>(
    pick(rules, "LATE_TIER") ?? {
      kind: "LATE_TIER",
      graceMinutes: 15,
      tiers: [{ overMinutes: 15, days: "0.25" }],
      freeLatesPerMonth: 0,
    },
  );
  const [early, setEarly] = useState<Early | null>(pick(rules, "EARLY_LEAVE") ?? null);
  const [absence, setAbsence] = useState(pick(rules, "ABSENCE")?.multiplier ?? "1");
  const rep = pick(rules, "MISSING_REPORT");
  const [reportDays, setReportDays] = useState(rep?.days ?? "0.25");
  const [reportStatuses, setReportStatuses] = useState<("MISSING" | "REJECTED")[]>(
    rep?.statuses ?? ["MISSING", "REJECTED"],
  );
  const [pingDays, setPingDays] = useState(pick(rules, "MISSED_PING")?.days ?? "0.25");
  const ot = pick(rules, "OVERTIME");
  const [otMult, setOtMult] = useState(ot?.multiplier ?? "1.5");
  const [otApproval, setOtApproval] = useState(ot?.requiresApproval ?? true);
  const [incentives, setIncentives] = useState<Incentive[]>(
    rules.filter((r): r is Incentive => r.kind === "FIXED_INCENTIVE"),
  );
  const [note, setNote] = useState("");
  const dis = !canEdit;

  const build = (): PolicyRules => [
    { ...late, tiers: late.tiers.map((x) => ({ overMinutes: x.overMinutes, days: normalizeNumberInput(x.days) })) },
    ...(early
      ? [
          {
            ...early,
            tiers: early.tiers.map((x) => ({ overMinutes: x.overMinutes, days: normalizeNumberInput(x.days) })),
          },
        ]
      : []),
    { kind: "ABSENCE", multiplier: normalizeNumberInput(absence) },
    { kind: "MISSING_REPORT", days: normalizeNumberInput(reportDays), statuses: reportStatuses },
    { kind: "MISSED_PING", days: normalizeNumberInput(pingDays) },
    { kind: "OVERTIME", multiplier: normalizeNumberInput(otMult), requiresApproval: otApproval },
    ...incentives.map((x) => ({ ...x, amount: normalizeNumberInput(x.amount) })),
  ];

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => savePolicyAction({ daysPerMonth: Number(days), rules: build(), note: note.trim() || null }),
          (v) => (toast.success(t("saved", { n: v.versionNo })), router.refresh()),
          { inline: true },
        );
      }}
    >
      <fieldset disabled={dis} className="space-y-6">
        <Section title={t("daysPerMonth")}>
          <Field id="pol-days" label={t("daysPerMonth")} className="max-w-48">
            <Input
              id="pol-days"
              inputMode="numeric"
              dir="ltr"
              value={days}
              onChange={(e) => setDays(normalizeNumberInput(e.target.value))}
            />
          </Field>
        </Section>
        <TierSection
          id="late"
          title={t("late")}
          grace={late.graceMinutes}
          tiers={late.tiers}
          onGrace={(g) => setLate({ ...late, graceMinutes: g })}
          onTiers={(ts) => setLate({ ...late, tiers: ts })}
        >
          <Field id="late-free" label={t("freeLates")} className="max-w-72">
            <Input
              id="late-free"
              inputMode="numeric"
              dir="ltr"
              value={String(late.freeLatesPerMonth)}
              onChange={(e) =>
                setLate({ ...late, freeLatesPerMonth: Number(normalizeNumberInput(e.target.value) || "0") })
              }
            />
          </Field>
        </TierSection>
        {early ? (
          <TierSection
            id="early"
            title={t("early")}
            grace={early.graceMinutes}
            tiers={early.tiers}
            onGrace={(g) => setEarly({ ...early, graceMinutes: g })}
            onTiers={(ts) => setEarly({ ...early, tiers: ts })}
          />
        ) : null}
        <Section title={t("absence")}>
          <Field id="abs" label={t("absenceDays")} className="max-w-48">
            <Input
              id="abs"
              inputMode="decimal"
              dir="ltr"
              value={absence}
              onChange={(e) => setAbsence(e.target.value)}
            />
          </Field>
        </Section>
        <Section title={t("report")}>
          <div className="flex flex-wrap items-end gap-4">
            <Field id="rep" label={t("reportDays")} className="max-w-48">
              <Input
                id="rep"
                inputMode="decimal"
                dir="ltr"
                value={reportDays}
                onChange={(e) => setReportDays(e.target.value)}
              />
            </Field>
            {(["MISSING", "REJECTED"] as const).map((s) => (
              <label key={s} className="flex min-h-11 items-center gap-2">
                <Checkbox
                  checked={reportStatuses.includes(s)}
                  onChange={(e) =>
                    setReportStatuses((xs) => (e.target.checked ? [...xs, s] : xs.filter((x) => x !== s)))
                  }
                />
                <span>{s === "MISSING" ? t("reportMissing") : t("reportRejected")}</span>
              </label>
            ))}
          </div>
        </Section>
        <Section title={t("ping")}>
          <Field id="ping" label={t("pingDays")} className="max-w-48">
            <Input
              id="ping"
              inputMode="decimal"
              dir="ltr"
              value={pingDays}
              onChange={(e) => setPingDays(e.target.value)}
            />
          </Field>
        </Section>
        <Section title={t("overtime")}>
          <div className="flex flex-wrap items-end gap-4">
            <Field id="otm" label={t("overtimeMultiplier")} className="max-w-48">
              <Input
                id="otm"
                inputMode="decimal"
                dir="ltr"
                value={otMult}
                onChange={(e) => setOtMult(e.target.value)}
              />
            </Field>
            <label className="flex min-h-11 items-center gap-2">
              <Checkbox checked={otApproval} onChange={(e) => setOtApproval(e.target.checked)} />
              <span>{t("requiresApproval")}</span>
            </label>
          </div>
        </Section>
        <Section title={t("incentives")}>
          {incentives.length === 0 ? <p className="text-sm text-ink-500">{t("noIncentives")}</p> : null}
          {incentives.map((x, k) => (
            <div key={k} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_8rem_14rem_auto]">
              <Field id={`inc-l-${k}`} label={t("incentiveLabel")} className="col-span-2 sm:col-span-1">
                <Input
                  id={`inc-l-${k}`}
                  value={x.label}
                  onChange={(e) =>
                    setIncentives((xs) => xs.map((y, j) => (j === k ? { ...y, label: e.target.value } : y)))
                  }
                />
              </Field>
              <Field id={`inc-a-${k}`} label={t("incentiveAmount")}>
                <Input
                  id={`inc-a-${k}`}
                  inputMode="decimal"
                  dir="ltr"
                  value={x.amount}
                  onChange={(e) =>
                    setIncentives((xs) =>
                      xs.map((y, j) => (j === k ? { ...y, amount: normalizeNumberInput(e.target.value) } : y)),
                    )
                  }
                />
              </Field>
              <Field id={`inc-c-${k}`} label={t("condition")}>
                <NativeSelect
                  id={`inc-c-${k}`}
                  value={x.condition}
                  onChange={(e) =>
                    setIncentives((xs) =>
                      xs.map((y, j) => (j === k ? { ...y, condition: e.target.value as Incentive["condition"] } : y)),
                    )
                  }
                >
                  <option value="NO_DEDUCTIONS">{t("conditions.NO_DEDUCTIONS")}</option>
                  <option value="NO_ABSENCE_NO_LATE">{t("conditions.NO_ABSENCE_NO_LATE")}</option>
                </NativeSelect>
              </Field>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-11"
                aria-label={t("remove")}
                onClick={() => setIncentives((xs) => xs.filter((_, j) => j !== k))}
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              setIncentives((xs) => [
                ...xs,
                { kind: "FIXED_INCENTIVE", label: "", amount: "", condition: "NO_DEDUCTIONS" },
              ])
            }
          >
            <Plus aria-hidden />
            {t("addIncentive")}
          </Button>
        </Section>
        {canEdit ? (
          <Field id="pol-note" label={t("note")}>
            <Textarea id="pol-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        ) : null}
      </fieldset>
      <InlineError error={error} />
      {canEdit ? (
        <Button type="submit" size="lg" wrap loading={pending}>
          {t("save")}
        </Button>
      ) : (
        <p className="text-sm text-ink-500">{t("ownerOnly")}</p>
      )}
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-card bg-surface p-4 shadow-card md:p-6">
      <h2 className="font-display text-lg text-ink-900">{title}</h2>
      {children}
    </section>
  );
}

function TierSection({
  id,
  title,
  grace,
  tiers,
  onGrace,
  onTiers,
  children,
}: {
  id: string;
  title: string;
  grace: number;
  tiers: Tier[];
  onGrace: (g: number) => void;
  onTiers: (t: Tier[]) => void;
  children?: React.ReactNode;
}) {
  const t = useTranslations("policy");
  return (
    <Section title={title}>
      <Field id={`${id}-grace`} label={t("graceMinutes")} className="max-w-48">
        <Input
          id={`${id}-grace`}
          inputMode="numeric"
          dir="ltr"
          value={String(grace)}
          onChange={(e) => onGrace(Number(normalizeNumberInput(e.target.value) || "0"))}
        />
      </Field>
      <p className="text-sm font-medium text-ink-900">{t("tiers")}</p>
      {tiers.map((x, k) => (
        <div key={k} className="flex flex-wrap items-end gap-2">
          <Field id={`${id}-o-${k}`} label={t("overMinutes")} className="w-40">
            <Input
              id={`${id}-o-${k}`}
              inputMode="numeric"
              dir="ltr"
              value={String(x.overMinutes)}
              onChange={(e) =>
                onTiers(
                  tiers.map((y, j) =>
                    j === k ? { ...y, overMinutes: Number(normalizeNumberInput(e.target.value) || "0") } : y,
                  ),
                )
              }
            />
          </Field>
          <Field id={`${id}-d-${k}`} label={t("days")} className="w-40">
            <Input
              id={`${id}-d-${k}`}
              inputMode="decimal"
              dir="ltr"
              value={x.days}
              onChange={(e) => onTiers(tiers.map((y, j) => (j === k ? { ...y, days: e.target.value } : y)))}
            />
          </Field>
          {tiers.length > 1 ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-11"
              aria-label={t("removeTier")}
              onClick={() => onTiers(tiers.filter((_, j) => j !== k))}
            >
              <Trash2 aria-hidden />
            </Button>
          ) : null}
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        onClick={() =>
          onTiers([
            ...tiers,
            { overMinutes: (tiers.at(-1)?.overMinutes ?? 0) + 30, days: tiers.at(-1)?.days ?? "0.25" },
          ])
        }
      >
        <Plus aria-hidden />
        {t("addTier")}
      </Button>
      {children}
    </Section>
  );
}
