"use client";
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  Copy,
  CopyPlus,
  FileDown,
  FileSpreadsheet,
  FolderPlus,
  History,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Save,
  Send,
  Undo2,
  UserPlus,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { FileUpload, type Attachment } from "@/components/trust/file-upload";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { D, sum } from "@/lib/money";
import { dmy } from "@/lib/time";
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
  removeZeroLinesAction,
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
import { VersionTabs } from "../version-tabs";
import { Ctx, useEditor, type EditorCtx } from "./context";
import { saveThenFreeze, type Unsaved } from "./unsaved";
import { ClientDialog, DecisionCard, DetailsDialog } from "./dialogs-details";
import { LineGrid } from "./line-grid";
import { CoverPicture, PicturesDialog } from "./photos";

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
  | { kind: "details" }
  | { kind: "client" }
  | { kind: "pictures"; sectionId: string | null }
  | null;

interface Perms {
  edit: boolean;
  send: boolean;
  decide: boolean;
  createProject: boolean;
  createClient: boolean;
}

export function EstimateEditor({
  initial,
  drift,
  perms,
  contractors,
  suppliers,
  units,
  categories,
  regions,
  defaultPdf,
  materialsNote = "",
  project = null,
}: {
  /** The project made from this accepted version, when there is one. */
  project?: { id: string; code: string } | null;
  materialsNote?: string;
  initial: EditorDto;
  drift: DriftRow[];
  perms: Perms;
  contractors: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  units: { code: string; nameAr: string }[];
  categories: { id: string; nameAr: string; parentId: string | null }[];
  regions: { id: string; nameAr: string }[];
  /** setting estimate.defaultPdfVariant */
  defaultPdf: string;
}) {
  const [dto, setDto] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    // the server page re-rendered (router.refresh / navigation): adopt it
    setSeen(initial);
    setDto(initial);
  }
  const [pending, start] = useTransition();
  const unsaved = useRef<Unsaved>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [dlg, setDlg] = useState<Dlg>(null);
  const errorText = useErrorText();
  const router = useRouter();
  const t = useTranslations("estimates");
  const editable = perms.edit && dto.version.status === "DRAFT";

  const mutate: EditorCtx["mutate"] = (fn, onOk, opts = {}) =>
    start(async () => {
      setError(null);
      const r = (await fn()) as ActionResult<unknown>;
      if (!r.ok) {
        if (opts.onFail) opts.onFail(errorText(r));
        else if (opts.inline) setError(errorText(r));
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
    unsaved,
    error,
    setError,
    editable,
    internal: dto.internal,
    contractors,
    suppliers,
    units,
    materialsNote,
  };
  const close = () => {
    setError(null);
    setDlg(null);
  };

  return (
    <Ctx.Provider value={ctx}>
      <HeaderBar perms={perms} project={project} defaultPdf={defaultPdf} onDialog={setDlg} />
      <VersionTabs
        estimateId={dto.estimate.id}
        versionNo={dto.version.versionNo}
        versions={dto.versions.length}
        isTemplate={dto.estimate.kind === "TEMPLATE"}
      />
      {dto.version.expired ? (
        <p role="status" className="mb-4 rounded-panel bg-warning-50 px-4 py-3 text-sm text-warning-700">
          {t("editor.expired")}
        </p>
      ) : null}
      <DecisionCard />
      {dto.version.status === "DRAFT" && drift.length > 0 ? <DriftBanner drift={drift} /> : null}
      {editable && dto.estimate.kind === "ESTIMATE" ? <ZeroBanner /> : null}
      {/* an editable costing grid is ten columns wide: it keeps the full width until the screen can hold both */}
      <div
        className={cn(
          "grid gap-6",
          editable && dto.internal
            ? "min-[85rem]:grid-cols-[minmax(0,1fr)_18rem]"
            : "xl:grid-cols-[minmax(0,1fr)_18rem]",
        )}
      >
        <div className="min-w-0 space-y-4" aria-busy={pending || undefined}>
          <LineGrid
            onOverride={(line) => setDlg({ kind: "override", line })}
            onCustomLine={(sectionId) => setDlg({ kind: "custom", sectionId })}
            onPictures={(sectionId) => setDlg({ kind: "pictures", sectionId })}
          />
          {editable ? <AddSectionBar onFromCategories={() => setDlg({ kind: "sections" })} /> : null}
        </div>
        <TotalsPanel onDialog={setDlg} />
      </div>
      {editable ? <RunningTotal wide={dto.internal} /> : null}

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
        {dlg?.kind === "details" ? (
          <DetailsDialog regions={regions} canCreateClient={perms.createClient} onDone={close} />
        ) : null}
        {dlg?.kind === "client" ? <ClientDialog canCreateClient={perms.createClient} onDone={close} /> : null}
        {dlg?.kind === "pictures" ? <PicturesDialog sectionId={dlg.sectionId} onDone={close} /> : null}
      </Dialog>
    </Ctx.Provider>
  );
}

// ───────────── header bar ─────────────

/** Exported for its tests. */
export function HeaderBar({
  perms,
  project,
  defaultPdf,
  onDialog,
}: {
  perms: Perms;
  project: { id: string; code: string } | null;
  defaultPdf: string;
  onDialog: (d: Dlg) => void;
}) {
  const t = useTranslations("estimates");
  const { dto, mutate, pending, unsaved } = useEditor();
  const router = useRouter();
  const v = dto.version;
  const isTemplate = dto.estimate.kind === "TEMPLATE";
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4" data-version-id={v.id}>
      <div className="flex min-w-0 flex-wrap items-start gap-4">
        <CoverPicture onOpen={() => onDialog({ kind: "pictures", sectionId: null })} />
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-sm text-ink-500">
            <Link href={isTemplate ? "/estimates/templates" : "/estimates"} className="tap-area hover:underline">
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
            <span className="tabular">· {t("editor.pricesAsOf", { date: dmy(v.priceListAsOf) })}</span>
            {v.validUntil ? (
              <span className="tabular">· {t("editor.validUntil", { date: dmy(v.validUntil) })}</span>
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
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!isTemplate ? <PdfMenu defaultVariant={defaultPdf} /> : null}
        {perms.edit && v.status === "DRAFT" ? (
          <Button variant="secondary" onClick={() => onDialog({ kind: "details" })}>
            <Pencil aria-hidden />
            {t("actions.editDetails")}
          </Button>
        ) : null}
        {perms.edit && !isTemplate && v.status !== "DRAFT" && !dto.estimate.client ? (
          <Button variant="secondary" onClick={() => onDialog({ kind: "client" })}>
            <UserPlus aria-hidden />
            {t("actions.addClient")}
          </Button>
        ) : null}
        {perms.edit && v.status === "DRAFT" && !isTemplate ? (
          <Button
            loading={pending}
            onClick={() =>
              mutate(
                () => saveThenFreeze(unsaved.current, v.editRevision, () => submitForReviewAction({ versionId: v.id })),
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
          <Button onClick={() => onDialog({ kind: "decision" })}>{t("actions.decision")}</Button>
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
        {v.status === "ACCEPTED" && project ? (
          <Button asChild>
            <Link href={`/projects/${project.id}`}>
              <Building2 aria-hidden />
              {t("actions.openProject")}
            </Link>
          </Button>
        ) : null}
        {v.status === "ACCEPTED" && !project && perms.createProject && dto.estimate.client ? (
          <Button asChild>
            <Link href={`/projects?from=${v.id}`}>
              <Building2 aria-hidden />
              {t("actions.createProject")}
            </Link>
          </Button>
        ) : null}
        {perms.edit && !isTemplate ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={t("actions.more")}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => router.push(`/estimates?new=1&copy=${v.id}`)}>
                <Copy aria-hidden />
                {t("actions.copy")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onDialog({ kind: "template" })}>
                <Save aria-hidden />
                {t("actions.saveTemplate")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  );
}

/** The company's default layout in one tap; the other layouts behind the arrow. */
function PdfMenu({ defaultVariant }: { defaultVariant: string }) {
  const t = useTranslations("estimates.pdf");
  const tx = useTranslations("estimates.excel");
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
  const first = variants.find((v) => v === defaultVariant) ?? "client-summary";
  return (
    <div className="flex items-center gap-1">
      <Button variant="secondary" loading={busy} onClick={() => open(first)}>
        <FileDown aria-hidden />
        {t("menu")}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="icon" aria-label={t("others")} disabled={busy}>
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {variants.map((v) => (
            <DropdownMenuItem key={v} onSelect={() => open(v)}>
              {t(`variants.${v}`)}
              {v === first ? <span className="ms-auto text-xs text-ink-500">{t("default")}</span> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {(dto.internal ? (["client", "internal"] as const) : (["client"] as const)).map((layout) => (
            <DropdownMenuItem key={layout} asChild>
              <a href={`/api/estimates/${dto.version.id}/xlsx?layout=${layout}`} download>
                <FileSpreadsheet aria-hidden />
                {tx(layout)}
              </a>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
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
              ({ newPrices: n }) => toast.success([t("refreshed"), n ? t("newPrices", { n }) : ""].join(" ").trim()),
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

/** Lines of the template this apartment has none of: an estimate can't be submitted with them. */
function ZeroBanner() {
  const t = useTranslations("estimates.grid");
  const { dto, mutate, pending } = useEditor();
  const [ask, confirmDialog] = useConfirm();
  const n = dto.sections.flatMap((s) => s.lines).filter((l) => D(l.qty).isZero()).length;
  if (!n) return null;
  return (
    <div
      role="status"
      data-testid="zero-lines"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-panel bg-warning-50 px-4 py-3 text-sm text-warning-700"
    >
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 basis-60">
        <span className="font-medium">{t("zeroTitle", { n })}.</span> {t("zeroBody")}
      </p>
      <Button
        size="sm"
        variant="secondary"
        loading={pending}
        onClick={async () => {
          if (
            !(await ask({
              title: t("zeroConfirm", { n }),
              body: t("zeroConfirmBody"),
              action: t("zeroConfirmAction"),
              danger: true,
            }))
          )
            return;
          mutate(
            () => removeZeroLinesAction({ versionId: dto.version.id }),
            (r) => toast.success(t("zeroRemoved", { n: r.removed })),
          );
        }}
      >
        {t("zeroRemove")}
      </Button>
      {confirmDialog}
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
          className="h-10 min-w-[min(100%,12rem)] flex-1"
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

/** While quantities are being typed, the total stays on screen until the totals panel itself fits beside the grid. */
function RunningTotal({ wide }: { wide: boolean }) {
  const t = useTranslations("estimates.totals");
  const { dto, pending } = useEditor();
  return (
    <div
      className={cn(
        "sticky bottom-3 z-20 mt-4 flex flex-wrap items-center justify-between gap-x-3 rounded-panel bg-ink-950 px-4 py-2.5 text-cream shadow-raised",
        wide ? "min-[85rem]:hidden" : "xl:hidden",
      )}
    >
      <p className="min-w-0">
        <span className="block text-xs text-ink-300">{t("grandTotal")}</span>
        <MoneyText
          value={dto.version.grandTotal}
          tone="inherit"
          className={cn("font-display text-lg transition-opacity", pending && "opacity-60")}
        />
      </p>
      <a
        href="#estimate-totals"
        className="inline-flex min-h-11 items-center rounded-control px-3 text-sm text-gold-300 hover:text-cream focus-visible:outline-2 focus-visible:outline-gold-500"
      >
        {t("breakdown")}
      </a>
    </div>
  );
}

function TotalsPanel({ onDialog }: { onDialog: (d: Dlg) => void }) {
  const t = useTranslations("estimates.totals");
  const { dto, mutate, editable, internal, unsaved, pending } = useEditor();
  const v = dto.version;
  const [pct, setPct] = useState(v.supervisionPct);
  const [seen, setSeen] = useState(v.supervisionPct);
  if (seen !== v.supervisionPct) {
    setSeen(v.supervisionPct);
    setPct(v.supervisionPct);
  }
  useEffect(() => {
    const fields = unsaved.current;
    fields.set("supervision", () =>
      editable && pct !== v.supervisionPct
        ? {
            save: (revision) =>
              updateHeaderAction({ versionId: v.id, expectedRevision: revision, supervisionPct: pct }),
          }
        : null,
    );
    return () => void fields.delete("supervision");
  });
  return (
    <aside
      aria-label={t("title")}
      id="estimate-totals"
      className="scroll-mt-20 space-y-4 xl:sticky xl:top-20 xl:self-start"
    >
      {/* one sheet that adds up: the parts, then the sum on the page's one gold band */}
      <Card className="overflow-clip p-0 md:p-0">
        <SumList className="p-5" data-testid="totals">
          {internal && v.subtotalMaterials !== null ? (
            <SumRow label={t("materials")}>
              <MoneyText value={v.subtotalMaterials} />
            </SumRow>
          ) : null}
          {internal && v.subtotalLabor !== null ? (
            <SumRow label={t("labor")}>
              <MoneyText value={v.subtotalLabor} />
            </SumRow>
          ) : null}
          <SumRow label={t("direct")} strong>
            <MoneyText value={v.directCost} />
          </SumRow>
          {editable ? (
            <SumRow label={<label htmlFor="sup-pct">{t("supervision")}</label>}>
              <span className="inline-flex items-center gap-1.5">
                <Input
                  id="sup-pct"
                  value={pct}
                  dir="ltr"
                  inputMode="decimal"
                  className="h-9 w-20 px-2 text-end tabular pointer-coarse:h-11"
                  onChange={(e) => setPct(e.target.value)}
                  onBlur={() =>
                    pct !== v.supervisionPct &&
                    mutate(() =>
                      updateHeaderAction({ versionId: v.id, expectedRevision: v.editRevision, supervisionPct: pct }),
                    )
                  }
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
                <span className="text-ink-500">%</span>
              </span>
            </SumRow>
          ) : null}
          <SumRow
            label={
              editable ? (
                t("supervisionAmount")
              ) : (
                <>
                  {t("supervisionAmount")} <bdi dir="ltr">({v.supervisionPct}%)</bdi>
                </>
              )
            }
          >
            <MoneyText value={v.supervisionAmount} />
          </SumRow>
          <SumRow
            label={
              <>
                {t("discount")}
                {editable ? (
                  <Button variant="ghost" size="sm" className="ms-1" onClick={() => onDialog({ kind: "discount" })}>
                    {t("editDiscount")}
                  </Button>
                ) : null}
                {v.discountReason ? <span className="block text-xs">{v.discountReason}</span> : null}
              </>
            }
          >
            <MoneyText value={v.discountAmount} />
          </SumRow>
        </SumList>
        <div className="px-5 py-4 text-ink-950 bg-gold-gradient">
          <p className="text-sm font-medium">{t("grandTotal")}</p>
          <p className="mt-1 font-display text-[min(1.5rem,7vw)] leading-8">
            <MoneyText value={v.grandTotal} tone="inherit" />
          </p>
        </div>
        {D(v.clientMaterialsTotal).gt(0) ? (
          <div className="space-y-3 p-5" data-testid="client-materials">
            <SumList>
              <SumRow label={t("clientMaterials")}>
                <MoneyText value={v.clientMaterialsTotal} />
              </SumRow>
              <SumRow
                strong
                label={
                  <>
                    {t("finishingCost")}
                    <span className="block text-xs font-normal text-ink-500">{t("finishingHint")}</span>
                  </>
                }
              >
                <MoneyText value={v.finishingCost} />
              </SumRow>
            </SumList>
            <label className="flex min-h-9 items-center gap-2 text-sm text-ink-700 pointer-coarse:min-h-11">
              <Checkbox
                checked={v.superviseClientMaterials}
                disabled={!editable || pending}
                onChange={(e) => {
                  const on = e.target.checked;
                  mutate(() =>
                    updateHeaderAction({
                      versionId: v.id,
                      expectedRevision: v.editRevision,
                      superviseClientMaterials: on,
                    }),
                  );
                }}
              />
              {t("supervise")}
            </label>
          </div>
        ) : null}
      </Card>
      {internal && dto.margin ? (
        <Card className="bg-surface-2">
          <h2 className="mb-2 text-sm font-medium text-ink-900">{t("internal")}</h2>
          <SumList>
            <SumRow label={t("cost")}>
              <MoneyText value={dto.margin.cost} />
            </SumRow>
            <SumRow label={t("margin")} strong>
              <MoneyText value={dto.margin.margin} />
            </SumRow>
            <SumRow label={t("marginPct")}>
              <bdi dir="ltr">{dto.margin.marginPct}%</bdi>
            </SumRow>
          </SumList>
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
          <p className="text-sm text-ink-500">{t("noTerms")}</p>
        ) : (
          <SumList>
            {dto.paymentTerms.map((p) => (
              <SumRow
                key={p.id}
                label={
                  <>
                    {p.label} <bdi dir="ltr">{p.percent}%</bdi>
                  </>
                }
              >
                <MoneyText value={p.amount} />
              </SumRow>
            ))}
          </SumList>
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
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-500">
        <span>
          {t("computed")}: <MoneyText value={line.computedUnitPrice ?? line.unitPrice} />
        </span>
        {line.overridden && !line.isCustom ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => mutate(() => clearOverrideAction({ lineId: line.id }), onDone)}
          >
            <Undo2 aria-hidden className="rtl:-scale-x-100" />
            {t("clear")}
          </Button>
        ) : null}
      </div>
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
        <div className="flex justify-end gap-2">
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
                discountReasonOnPdf: f.get("onPdf") === "on",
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
        <Field id="d-reason" label={t("discountReason")} hint={t("discountReasonHint")}>
          <Input id="d-reason" name="reason" defaultValue={v.discountReason ?? ""} />
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink-700">
          <input
            type="checkbox"
            name="onPdf"
            defaultChecked={v.discountReasonOnPdf}
            className="size-4 accent-ink-950"
          />
          {t("showReason")}
        </label>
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
  const router = useRouter();
  const [decision, setDecision] = useState<"ACCEPTED" | "REJECTED">(dto.version.expired ? "REJECTED" : "ACCEPTED");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const clientId = dto.estimate.client?.id;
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
            () =>
              recordDecisionAction({
                versionId: dto.version.id,
                decision,
                reason: String(f.get("reason") ?? ""),
                evidenceAssetId: files[0]?.id ?? null,
              }),
            () => {
              onDone();
              // the decision card and the project button come from the fresh page
              router.refresh();
            },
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
        {clientId ? (
          <FileUpload
            label={t("evidence")}
            hint={t("evidenceHint")}
            kind="DOCUMENT"
            documents
            target={{ clientId }}
            value={files}
            onChange={setFiles}
            onBusy={setUploading}
          />
        ) : null}
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button
            type="submit"
            loading={pending}
            disabled={uploading}
            variant={decision === "REJECTED" ? "danger" : "primary"}
          >
            {decision === "REJECTED" ? tc("recordRejected") : tc("recordAccepted")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function ReturnDialog({ onDone }: { onDone: () => void }) {
  const t = useTranslations("estimates.editor");
  const ta = useTranslations("estimates.actions");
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
            {ta("return")}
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
      {dto.estimate.client ? null : (
        <p role="alert" className="mt-4 rounded-panel bg-warning-50 px-3 py-2 text-sm text-warning-700">
          {t("sendNeedsClient")}
        </p>
      )}
      <InlineError error={error} />
      <div className="mt-6 flex justify-end">
        <Button
          loading={pending}
          disabled={!dto.estimate.client}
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
          const f = new FormData(e.currentTarget);
          mutate(
            () =>
              saveTemplateAction({
                versionId: dto.version.id,
                title: String(f.get("title") ?? ""),
                keepRooms: f.has("keepRooms"),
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
        {dto.version.hasRooms || dto.version.hasSheets ? (
          <div>
            <label className="flex items-center gap-2 text-sm text-ink-900 pointer-coarse:min-h-11">
              <Checkbox name="keepRooms" aria-describedby="t-rooms" />
              {t("keepRooms")}
            </label>
            <p id="t-rooms" className="mt-1 text-xs leading-5 text-ink-500">
              {t("keepRoomsHint")}
            </p>
          </div>
        ) : null}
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
          <label key={c.id} className="flex items-center gap-2 text-sm text-ink-700 pointer-coarse:min-h-11">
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
