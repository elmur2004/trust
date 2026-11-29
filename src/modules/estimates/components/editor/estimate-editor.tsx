"use client";
import {
  AlertTriangle,
  Check,
  CopyPlus,
  FileDown,
  FolderPlus,
  History,
  RefreshCw,
  Save,
  Send,
  Undo2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { HeroKpiCard } from "@/components/trust/kpi-card";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { D, sum } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  addCustomLineAction,
  addSectionAction,
  addSectionsFromCategoriesAction,
  clearOverrideAction,
  createNextVersionAction,
  overrideLineAction,
  recordDecisionAction,
  refreshPricesAction,
  returnToDraftAction,
  saveTemplateAction,
  sendVersionAction,
  setPaymentTermsAction,
  submitForReviewAction,
  updateHeaderAction,
} from "../../actions";
import type { DriftRow } from "../../service";
import type { EditorDto, EditorLine } from "../../repo";
import { EstimateStatusChip } from "../status";
import { Ctx, useEditor, type EditorCtx } from "./context";
import { LineGrid } from "./line-grid";

type Dlg =
  | { kind: "override"; line: EditorLine }
  | { kind: "custom"; sectionId: string }
  | { kind: "discount" }
  | { kind: "terms" }
  | { kind: "decision" }
  | { kind: "return" }
  | { kind: "template" }
  | { kind: "send" }
  | { kind: "sections" }
  | null;

interface Perms {
  edit: boolean;
  send: boolean;
  decide: boolean;
}

export function EstimateEditor({
  initial,
  drift,
  perms,
  contractors,
  units,
  categories,
  materialsNote = "",
}: {
  materialsNote?: string;
  initial: EditorDto;
  drift: DriftRow[];
  perms: Perms;
  contractors: { id: string; name: string }[];
  units: { code: string; nameAr: string }[];
  categories: { id: string; nameAr: string; parentId: string | null }[];
}) {
  const [dto, setDto] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    // the server page re-rendered (router.refresh / navigation): adopt it
    setSeen(initial);
    setDto(initial);
  }
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dlg, setDlg] = useState<Dlg>(null);
  const errorText = useErrorText();
  const router = useRouter();
  const editable = perms.edit && dto.version.status === "DRAFT";

  const mutate: EditorCtx["mutate"] = (fn, onOk, opts = {}) =>
    start(async () => {
      setError(null);
      const r = (await fn()) as ActionResult<unknown>;
      if (!r.ok) {
        if (opts.inline) setError(errorText(r));
        else toast.error(errorText(r));
        if (r.code === "STALE" || r.code === "LOCKED") router.refresh();
        return;
      }
      const data = r.data as { editor?: EditorDto } | EditorDto | null;
      const next = data && "editor" in data ? data.editor : data && "version" in data ? data : null;
      if (next) setDto(next);
      onOk?.(r.data as never);
    });

  const ctx: EditorCtx = {
    dto,
    mutate,
    pending,
    error,
    setError,
    editable,
    internal: dto.internal,
    contractors,
    units,
    materialsNote,
  };
  const close = () => {
    setError(null);
    setDlg(null);
  };

  return (
    <Ctx.Provider value={ctx}>
      <HeaderBar perms={perms} onDialog={setDlg} />
      {dto.version.status === "DRAFT" && drift.length > 0 ? <DriftBanner drift={drift} /> : null}
      {dto.version.status === "REJECTED" && dto.version.rejectedReason ? (
        <p role="status" className="mb-4 rounded-panel bg-danger-50 px-4 py-3 text-sm text-danger-600">
          {dto.version.rejectedReason}
        </p>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4" aria-busy={pending || undefined}>
          <LineGrid
            onOverride={(line) => setDlg({ kind: "override", line })}
            onCustomLine={(sectionId) => setDlg({ kind: "custom", sectionId })}
          />
          {editable ? <AddSectionBar onFromCategories={() => setDlg({ kind: "sections" })} /> : null}
        </div>
        <TotalsPanel onDialog={setDlg} />
      </div>

      <Dialog open={dlg !== null} onOpenChange={(o) => !o && close()}>
        {dlg?.kind === "override" ? <OverrideDialog line={dlg.line} onDone={close} /> : null}
        {dlg?.kind === "custom" ? <CustomLineDialog sectionId={dlg.sectionId} onDone={close} /> : null}
        {dlg?.kind === "discount" ? <DiscountDialog onDone={close} /> : null}
        {dlg?.kind === "terms" ? <TermsDialog onDone={close} /> : null}
        {dlg?.kind === "decision" ? <DecisionDialog onDone={close} /> : null}
        {dlg?.kind === "return" ? <ReturnDialog onDone={close} /> : null}
        {dlg?.kind === "template" ? <TemplateDialog onDone={close} /> : null}
        {dlg?.kind === "send" ? <SendDialog onDone={close} /> : null}
        {dlg?.kind === "sections" ? <SectionsDialog categories={categories} onDone={close} /> : null}
      </Dialog>
    </Ctx.Provider>
  );
}

// ───────────── header bar ─────────────

function HeaderBar({ perms, onDialog }: { perms: Perms; onDialog: (d: Dlg) => void }) {
  const t = useTranslations("estimates");
  const { dto, mutate, pending } = useEditor();
  const router = useRouter();
  const v = dto.version;
  const isTemplate = dto.estimate.kind === "TEMPLATE";
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4" data-version-id={v.id}>
      <div className="min-w-0">
        <p className="text-sm text-ink-500">
          <Link href={isTemplate ? "/estimates/templates" : "/estimates"} className="hover:underline">
            {isTemplate ? t("templates.title") : t("list.title")}
          </Link>
          {dto.estimate.number ? (
            <>
              {" / "}
              <bdi dir="ltr">{dto.estimate.number}</bdi>
            </>
          ) : null}
        </p>
        <h1 className="mt-1 font-display text-2xl text-ink-900">{dto.estimate.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
          <EstimateStatusChip status={v.status} />
          {dto.estimate.client ? <span>{dto.estimate.client.name}</span> : null}
          <span>· {v.region.nameAr}</span>
          <span className="tabular">· {t("editor.pricesAsOf", { date: v.priceListAsOf })}</span>
          {v.validUntil && v.sentAt ? (
            <span className="tabular">· {t("editor.validUntil", { date: v.validUntil })}</span>
          ) : null}
        </div>
        {dto.versions.length > 1 ? (
          <nav aria-label={t("editor.versions")} className="mt-2 flex flex-wrap gap-1">
            {dto.versions.map((x) => (
              <Link
                key={x.id}
                href={`/estimates/${dto.estimate.id}/v/${x.versionNo}`}
                aria-current={x.id === v.id ? "page" : undefined}
                className={cn(
                  "rounded-full px-3 py-1 text-xs tabular",
                  x.id === v.id ? "bg-ink-950 text-cream" : "bg-ink-100 text-ink-700 hover:bg-ink-200",
                )}
              >
                v{x.versionNo}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!isTemplate ? <PdfMenu /> : null}
        {perms.edit && v.status === "DRAFT" && !isTemplate ? (
          <Button
            loading={pending}
            onClick={() =>
              mutate(
                () => submitForReviewAction({ versionId: v.id }),
                () => toast.success(t("editor.submitted")),
              )
            }
          >
            <Check aria-hidden />
            {t("actions.submit")}
          </Button>
        ) : null}
        {perms.edit && (v.status === "IN_REVIEW" || v.status === "APPROVED_INTERNAL") ? (
          <Button variant="secondary" onClick={() => onDialog({ kind: "return" })}>
            <Undo2 aria-hidden className="rtl:-scale-x-100" />
            {t("actions.return")}
          </Button>
        ) : null}
        {perms.send && v.status === "APPROVED_INTERNAL" ? (
          <Button onClick={() => onDialog({ kind: "send" })}>
            <Send aria-hidden className="rtl:-scale-x-100" />
            {t("actions.send")}
          </Button>
        ) : null}
        {perms.decide && v.status === "SENT" ? (
          <Button variant="gold" onClick={() => onDialog({ kind: "decision" })}>
            {t("actions.decision")}
          </Button>
        ) : null}
        {perms.edit && ["SENT", "REJECTED", "EXPIRED"].includes(v.status) && dto.versions.at(-1)?.id === v.id ? (
          <Button
            variant="secondary"
            loading={pending}
            onClick={() =>
              mutate(
                () => createNextVersionAction({ estimateId: dto.estimate.id }),
                (r) => router.push(`/estimates/${dto.estimate.id}/v/${(r as { versionNo: number }).versionNo}`),
              )
            }
          >
            <History aria-hidden />
            {t("actions.newVersion")}
          </Button>
        ) : null}
        {v.status === "ACCEPTED" ? (
          <Button variant="secondary" disabled title={t("editor.projectPhase4")}>
            {t("actions.createProject")}
          </Button>
        ) : null}
        {perms.edit && !isTemplate ? (
          <Button variant="ghost" onClick={() => onDialog({ kind: "template" })}>
            <Save aria-hidden />
            {t("actions.saveTemplate")}
          </Button>
        ) : null}
      </div>
    </header>
  );
}

function PdfMenu() {
  const t = useTranslations("estimates.pdf");
  const { dto } = useEditor();
  const [busy, setBusy] = useState(false);
  const variants = dto.internal
    ? (["client-summary", "client-detailed", "internal-costing", "materials-list"] as const)
    : (["client-summary", "client-detailed", "materials-list"] as const);
  const open = async (variant: string) => {
    setBusy(true);
    const url = `/api/pdf/estimate/${dto.version.id}?variant=${variant}`;
    // open the tab inside the click (popup blockers), point it at the file when it is ready
    const tab = window.open("about:blank", "_blank");
    try {
      for (let i = 0; i < 45; i++) {
        const r = await fetch(url, { method: "HEAD" });
        if (r.status === 200) {
          if (tab) tab.location.href = url;
          else window.open(url, "_blank");
          return;
        }
        if (r.status !== 202) {
          tab?.close();
          toast.error(t("failed"));
          return;
        }
        if (i === 0) toast(t("preparing"));
        await new Promise((res) => setTimeout(res, 2000));
      }
      tab?.close();
      toast.error(t("timeout"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" loading={busy}>
          <FileDown aria-hidden />
          {t("menu")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {variants.map((v) => (
          <DropdownMenuItem key={v} onSelect={() => open(v)}>
            {t(`variants.${v}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DriftBanner({ drift }: { drift: DriftRow[] }) {
  const t = useTranslations("estimates.editor");
  const { dto, mutate, pending, editable } = useEditor();
  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-panel bg-warning-50 px-4 py-3 text-sm text-warning-700"
    >
      <AlertTriangle className="size-4" aria-hidden />
      <span className="flex-1">{t("drift", { n: drift.length })}</span>
      {editable ? (
        <Button
          size="sm"
          variant="secondary"
          loading={pending}
          onClick={() =>
            mutate(
              () => refreshPricesAction({ versionId: dto.version.id }),
              () => toast.success(t("refreshed")),
            )
          }
        >
          <RefreshCw aria-hidden />
          {t("refresh")}
        </Button>
      ) : null}
    </div>
  );
}

function AddSectionBar({ onFromCategories }: { onFromCategories: () => void }) {
  const t = useTranslations("estimates.grid");
  const { dto, mutate } = useEditor();
  return (
    <Card className="p-3 md:p-3">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const v = String(new FormData(form).get("title") ?? "").trim();
          if (v)
            mutate(
              () => addSectionAction({ versionId: dto.version.id, titleAr: v }),
              () => form.reset(),
            );
        }}
      >
        <Input
          name="title"
          aria-label={t("newSection")}
          placeholder={`+ ${t("newSection")}`}
          className="h-10 min-w-48 flex-1"
        />
        <Button type="submit" variant="secondary">
          <FolderPlus aria-hidden />
          {t("addSection")}
        </Button>
        <Button type="button" variant="ghost" onClick={onFromCategories}>
          {t("fromCategories")}
        </Button>
      </form>
    </Card>
  );
}

// ───────────── totals ─────────────

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <dt className="text-ink-500">{label}</dt>
      <dd className={strong ? "font-medium text-ink-900" : undefined}>
        <MoneyText value={value} />
      </dd>
    </div>
  );
}

function TotalsPanel({ onDialog }: { onDialog: (d: Dlg) => void }) {
  const t = useTranslations("estimates.totals");
  const { dto, mutate, editable, internal } = useEditor();
  const v = dto.version;
  const [pct, setPct] = useState(v.supervisionPct);
  const [seen, setSeen] = useState(v.supervisionPct);
  if (seen !== v.supervisionPct) {
    setSeen(v.supervisionPct);
    setPct(v.supervisionPct);
  }
  return (
    <aside aria-label={t("title")} className="space-y-4 xl:sticky xl:top-4 xl:self-start">
      <HeroKpiCard label={t("grandTotal")} value={<MoneyText value={v.grandTotal} />} />
      <Card>
        <dl className="text-sm" data-testid="totals">
          {internal && v.subtotalMaterials !== null ? <Row label={t("materials")} value={v.subtotalMaterials} /> : null}
          {internal && v.subtotalLabor !== null ? <Row label={t("labor")} value={v.subtotalLabor} /> : null}
          <Row label={t("direct")} value={v.directCost} strong />
          <div className="flex items-center justify-between gap-3 py-1.5">
            <dt className="text-ink-500">
              <label htmlFor="sup-pct">{t("supervision")}</label>
            </dt>
            <dd className="flex items-center gap-2">
              {editable ? (
                <Input
                  id="sup-pct"
                  value={pct}
                  dir="ltr"
                  inputMode="decimal"
                  className="h-8 w-20 px-2 text-end tabular"
                  onChange={(e) => setPct(e.target.value)}
                  onBlur={() =>
                    pct !== v.supervisionPct &&
                    mutate(() =>
                      updateHeaderAction({ versionId: v.id, expectedRevision: v.editRevision, supervisionPct: pct }),
                    )
                  }
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
              ) : (
                <span className="tabular">{v.supervisionPct}</span>
              )}
              <span className="text-ink-500">%</span>
            </dd>
          </div>
          <Row label={t("supervisionAmount")} value={v.supervisionAmount} />
          <div className="flex items-center justify-between gap-3 py-1.5">
            <dt className="text-ink-500">{t("discount")}</dt>
            <dd className="flex items-center gap-2">
              <MoneyText value={v.discountAmount} />
              {editable ? (
                <Button variant="ghost" size="sm" onClick={() => onDialog({ kind: "discount" })}>
                  {t("editDiscount")}
                </Button>
              ) : null}
            </dd>
          </div>
          {v.discountReason ? <p className="pb-1 text-xs text-ink-500">{v.discountReason}</p> : null}
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-ink-200 pt-3">
            <dt className="font-medium text-ink-900">{t("grandTotal")}</dt>
            <dd className="font-display text-lg text-ink-900">
              <MoneyText value={v.grandTotal} />
            </dd>
          </div>
        </dl>
      </Card>
      {internal && dto.margin ? (
        <Card className="bg-surface-2">
          <h2 className="mb-2 text-sm font-medium text-ink-900">{t("internal")}</h2>
          <dl className="text-sm">
            <Row label={t("cost")} value={dto.margin.cost} />
            <Row label={t("margin")} value={dto.margin.margin} strong />
            <div className="flex justify-between py-1.5">
              <dt className="text-ink-500">{t("marginPct")}</dt>
              <dd className="tabular" dir="ltr">
                {dto.margin.marginPct}%
              </dd>
            </div>
          </dl>
        </Card>
      ) : null}
      <Card>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-medium text-ink-900">{t("terms")}</h2>
          {editable ? (
            <Button variant="ghost" size="sm" onClick={() => onDialog({ kind: "terms" })}>
              {t("editTerms")}
            </Button>
          ) : null}
        </div>
        {dto.paymentTerms.length === 0 ? (
          <p className="text-sm text-ink-400">{t("noTerms")}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {dto.paymentTerms.map((p) => (
              <li key={p.id} className="flex justify-between gap-2">
                <span className="text-ink-700">
                  {p.label} <span className="text-ink-400 tabular">({p.percent}%)</span>
                </span>
                <MoneyText value={p.amount} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </aside>
  );
}

// ───────────── dialogs ─────────────

function useClose(onDone: () => void) {
  const tc = useTranslations("common");
  return { tc, onDone };
}

function OverrideDialog({ line, onDone }: { line: EditorLine; onDone: () => void }) {
  const t = useTranslations("estimates.override");
  const { tc } = useClose(onDone);
  const { mutate, pending, error } = useEditor();
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("title")}</DialogTitle>
      <DialogDescription>{line.description}</DialogDescription>
      <p className="mt-4 text-sm text-ink-500">
        {t("computed")}: <MoneyText value={line.computedUnitPrice ?? line.unitPrice} />
      </p>
      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          mutate(
            () =>
              overrideLineAction({
                lineId: line.id,
                unitPrice: normalizeNumberInput(String(f.get("price") ?? "")),
                reason: String(f.get("reason") ?? ""),
              }),
            onDone,
            { inline: true },
          );
        }}
      >
        <Field id="o-price" label={t("newPrice")}>
          <Input
            id="o-price"
            name="price"
            defaultValue={line.overrideUnitPrice ?? line.computedUnitPrice ?? line.unitPrice}
            inputMode="decimal"
            dir="ltr"
            className="text-start tabular"
            required
            autoFocus
          />
        </Field>
        <Field id="o-reason" label={t("reason")}>
          <Textarea id="o-reason" name="reason" defaultValue={line.overrideReason ?? ""} required minLength={3} />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-between gap-2">
          {line.overridden && !line.isCustom ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => mutate(() => clearOverrideAction({ lineId: line.id }), onDone)}
            >
              <X aria-hidden />
              {t("clear")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function CustomLineDialog({ sectionId, onDone }: { sectionId: string; onDone: () => void }) {
  const t = useTranslations("estimates.custom");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error, units } = useEditor();
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("title")}</DialogTitle>
      <DialogDescription>{t("hint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          mutate(
            () =>
              addCustomLineAction({
                versionId: dto.version.id,
                sectionId,
                descriptionAr: s("desc"),
                unitCode: s("unit"),
                qty: normalizeNumberInput(s("qty")),
                unitPrice: normalizeNumberInput(s("price")),
                reason: s("reason"),
              }),
            onDone,
            { inline: true },
          );
        }}
      >
        <Field id="c-desc" label={t("description")}>
          <Input id="c-desc" name="desc" required minLength={2} autoFocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="c-unit" label={t("unit")}>
            <NativeSelect id="c-unit" name="unit" defaultValue="lumpsum">
              {units.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="c-qty" label={t("qty")}>
            <Input
              id="c-qty"
              name="qty"
              defaultValue="1"
              inputMode="decimal"
              dir="ltr"
              className="text-start tabular"
              required
            />
          </Field>
          <Field id="c-price" label={t("price")}>
            <Input id="c-price" name="price" inputMode="decimal" dir="ltr" className="text-start tabular" required />
          </Field>
        </div>
        <Field id="c-reason" label={t("reason")}>
          <Input id="c-reason" name="reason" required minLength={3} />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {tc("add")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function DiscountDialog({ onDone }: { onDone: () => void }) {
  const t = useTranslations("estimates.totals");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error } = useEditor();
  const v = dto.version;
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("discount")}</DialogTitle>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          mutate(
            () =>
              updateHeaderAction({
                versionId: v.id,
                expectedRevision: v.editRevision,
                discountAmount: normalizeNumberInput(String(f.get("amount") || "0")),
                discountReason: String(f.get("reason") ?? ""),
              }),
            onDone,
            { inline: true },
          );
        }}
      >
        <Field id="d-amount" label={t("discountAmount")}>
          <Input
            id="d-amount"
            name="amount"
            defaultValue={v.discountAmount}
            inputMode="decimal"
            dir="ltr"
            className="text-start tabular"
            autoFocus
          />
        </Field>
        <Field id="d-reason" label={t("discountReason")}>
          <Input id="d-reason" name="reason" defaultValue={v.discountReason ?? ""} />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function TermsDialog({ onDone }: { onDone: () => void }) {
  const t = useTranslations("estimates.totals");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error } = useEditor();
  const [rows, setRows] = useState(dto.paymentTerms.map((p) => ({ label: p.label, percent: p.percent })));
  let total = "0";
  try {
    total = sum(rows.map((r) => (r.percent ? D(r.percent) : D("0")))).toString();
  } catch {
    total = "?";
  }
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("terms")}</DialogTitle>
      <DialogDescription>{t("termsHint")}</DialogDescription>
      <div className="mt-6 space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex gap-2">
            <Input
              aria-label={t("termLabel")}
              value={r.label}
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
            />
            <Input
              aria-label={t("termPercent")}
              value={r.percent}
              inputMode="decimal"
              dir="ltr"
              className="w-24 text-end tabular"
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label={tc("remove")}
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
            >
              <X aria-hidden />
            </Button>
          </div>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setRows([...rows, { label: "", percent: "" }])}>
          {t("addTerm")}
        </Button>
        <p className={cn("text-sm tabular", total === "100" ? "text-success-600" : "text-warning-700")} dir="ltr">
          Σ {total}%
        </p>
      </div>
      <InlineError error={error} />
      <div className="mt-4 flex justify-end">
        <Button
          loading={pending}
          onClick={() =>
            mutate(
              () =>
                setPaymentTermsAction({
                  versionId: dto.version.id,
                  terms: rows.map((r) => ({ ...r, percent: normalizeNumberInput(r.percent) })),
                }),
              onDone,
              { inline: true },
            )
          }
        >
          {tc("save")}
        </Button>
      </div>
    </DialogContent>
  );
}

function DecisionDialog({ onDone }: { onDone: () => void }) {
  const t = useTranslations("estimates.decision");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error } = useEditor();
  const [decision, setDecision] = useState<"ACCEPTED" | "REJECTED">("ACCEPTED");
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("title")}</DialogTitle>
      <DialogDescription>{t("hint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          mutate(
            () => recordDecisionAction({ versionId: dto.version.id, decision, reason: String(f.get("reason") ?? "") }),
            onDone,
            { inline: true },
          );
        }}
      >
        <Field id="dc-decision" label={t("decision")}>
          <NativeSelect
            id="dc-decision"
            value={decision}
            onChange={(e) => setDecision(e.target.value as typeof decision)}
          >
            <option value="ACCEPTED">{t("accepted")}</option>
            <option value="REJECTED">{t("rejected")}</option>
          </NativeSelect>
        </Field>
        <Field id="dc-reason" label={decision === "REJECTED" ? t("reasonRequired") : t("note")}>
          <Textarea id="dc-reason" name="reason" required={decision === "REJECTED"} />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending} variant={decision === "REJECTED" ? "danger" : "primary"}>
            {tc("confirm")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function ReturnDialog({ onDone }: { onDone: () => void }) {
  const t = useTranslations("estimates.editor");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error } = useEditor();
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("returnTitle")}</DialogTitle>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutate(
            () =>
              returnToDraftAction({
                versionId: dto.version.id,
                reason: String(new FormData(e.currentTarget).get("reason") ?? ""),
              }),
            onDone,
            { inline: true },
          );
        }}
      >
        <Field id="r-reason" label={tc("reason")}>
          <Textarea id="r-reason" name="reason" required minLength={3} autoFocus />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {tc("confirm")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function SendDialog({ onDone }: { onDone: () => void }) {
  const t = useTranslations("estimates.editor");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error } = useEditor();
  const lines = dto.sections.reduce((n, s) => n + s.lines.length, 0);
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("sendTitle")}</DialogTitle>
      <DialogDescription>{t("sendHint")}</DialogDescription>
      <dl className="mt-6 space-y-2 rounded-panel bg-surface-2 p-4 text-sm ring-1 ring-ink-200">
        <div className="flex justify-between">
          <dt className="text-ink-500">{t("sendLines")}</dt>
          <dd className="tabular">{lines}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-ink-500">{t("sendTotal")}</dt>
          <dd>
            <MoneyText value={dto.version.grandTotal} />
          </dd>
        </div>
      </dl>
      <InlineError error={error} />
      <div className="mt-6 flex justify-end">
        <Button
          loading={pending}
          onClick={() =>
            mutate(
              () => sendVersionAction({ versionId: dto.version.id }),
              () => {
                toast.success(t("sent"));
                onDone();
              },
              { inline: true },
            )
          }
        >
          <Send aria-hidden className="rtl:-scale-x-100" />
          {t("sendConfirm")}
        </Button>
      </div>
    </DialogContent>
  );
}

function TemplateDialog({ onDone }: { onDone: () => void }) {
  const t = useTranslations("estimates.templates");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error } = useEditor();
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("saveTitle")}</DialogTitle>
      <DialogDescription>{t("saveHint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutate(
            () =>
              saveTemplateAction({
                versionId: dto.version.id,
                title: String(new FormData(e.currentTarget).get("title") ?? ""),
              }),
            () => {
              toast.success(t("saved"));
              onDone();
            },
            { inline: true },
          );
        }}
      >
        <Field id="t-title" label={t("name")}>
          <Input id="t-title" name="title" required minLength={2} defaultValue={dto.estimate.title} autoFocus />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            <CopyPlus aria-hidden />
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function SectionsDialog({
  categories,
  onDone,
}: {
  categories: { id: string; nameAr: string; parentId: string | null }[];
  onDone: () => void;
}) {
  const t = useTranslations("estimates.grid");
  const { tc } = useClose(onDone);
  const { dto, mutate, pending, error } = useEditor();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const tops = categories.filter((c) => !c.parentId);
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("fromCategories")}</DialogTitle>
      <div className="mt-6 grid grid-cols-2 gap-2">
        {tops.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm text-ink-700">
            <input
              type="checkbox"
              className="size-4 accent-ink-950"
              checked={sel.has(c.id)}
              onChange={(e) => {
                const n = new Set(sel);
                if (e.target.checked) n.add(c.id);
                else n.delete(c.id);
                setSel(n);
              }}
            />
            {c.nameAr}
          </label>
        ))}
      </div>
      <InlineError error={error} />
      <div className="mt-6 flex justify-end">
        <Button
          disabled={sel.size === 0}
          loading={pending}
          onClick={() =>
            mutate(
              () => addSectionsFromCategoriesAction({ versionId: dto.version.id, categoryIds: [...sel] }),
              onDone,
              { inline: true },
            )
          }
        >
          {tc("add")}
        </Button>
      </div>
    </DialogContent>
  );
}

export function useLocaleDate() {
  const locale = useLocale();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "medium",
    timeZone: "Africa/Cairo",
  });
}
