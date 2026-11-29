"use client";
import { Copy, MessageSquareText, MoreHorizontal, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input, NativeSelect } from "@/components/ui/input";
import { normalizeNumberInput } from "@/lib/digits";
import { cn } from "@/lib/utils";
import { searchItemsAction } from "@/modules/catalog/actions";
import {
  addBundleAction,
  addLineAction,
  deleteLineAction,
  deleteSectionAction,
  duplicateLineAction,
  renameSectionAction,
  setLineNoteAction,
  setQuantitiesAction,
  updateLineAction,
} from "../../actions";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import type { EditorDto, EditorLine } from "../../repo";
import { useEditor } from "./context";

type ItemOption = ComboOption & { unitCode: string };
type Section = EditorDto["sections"][number];

/** Focus registry: qty inputs by "sectionId:index"; the add-row combobox per section. */
const qtyId = (lineId: string) => `qty-${lineId}`;
const addId = (sectionId: string) => `add-${sectionId}`;
const focusById = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

export function LineGrid({
  onOverride,
  onCustomLine,
}: {
  onOverride: (l: EditorLine) => void;
  onCustomLine: (sectionId: string) => void;
}) {
  const { dto } = useEditor();
  const all = dto.sections.flatMap((s) => s.lines);
  return (
    <div className="space-y-4">
      {dto.sections.map((s) => (
        <SectionBlock key={s.id} section={s} allLines={all} onOverride={onOverride} onCustomLine={onCustomLine} />
      ))}
    </div>
  );
}

function SectionBlock({
  section,
  allLines,
  onOverride,
  onCustomLine,
}: {
  section: Section;
  allLines: EditorLine[];
  onOverride: (l: EditorLine) => void;
  onCustomLine: (sectionId: string) => void;
}) {
  const t = useTranslations("estimates.grid");
  const tc = useTranslations("common");
  const { dto, mutate, editable, internal } = useEditor();
  const [renaming, setRenaming] = useState(false);
  const cols = internal ? 10 : 7;

  return (
    <section
      aria-label={section.titleAr}
      className="overflow-hidden rounded-card bg-surface shadow-card"
      data-testid="estimate-section"
    >
      <header className="flex items-center justify-between gap-3 border-b border-ink-200 bg-surface-2 px-4 py-3">
        {renaming && editable ? (
          <form
            className="flex flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = String(new FormData(e.currentTarget).get("title") ?? "").trim();
              if (v)
                mutate(
                  () => renameSectionAction({ sectionId: section.id, titleAr: v }),
                  () => setRenaming(false),
                );
            }}
          >
            <Input
              name="title"
              defaultValue={section.titleAr}
              autoFocus
              aria-label={t("sectionTitle")}
              className="h-9"
            />
            <Button size="sm" type="submit">
              {tc("save")}
            </Button>
          </form>
        ) : (
          <h2 className="font-display text-base text-ink-900">{section.titleAr}</h2>
        )}
        <div className="flex items-center gap-2">
          <span className="text-sm text-ink-500">{t("subtotal")}</span>
          <MoneyText value={section.subtotal} className="font-medium text-ink-900" />
          {editable ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`${tc("actions")} — ${section.titleAr}`}>
                  <MoreHorizontal aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setRenaming(true)}>
                  <Pencil aria-hidden />
                  {t("rename")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onCustomLine(section.id)}>
                  <Plus aria-hidden />
                  {t("customLine")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-danger-600"
                  onSelect={() => {
                    if (section.lines.length === 0 || window.confirm(t("confirmDeleteSection")))
                      mutate(() => deleteSectionAction({ sectionId: section.id, versionId: dto.version.id }));
                  }}
                >
                  <Trash2 aria-hidden />
                  {t("deleteSection")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" aria-label={section.titleAr}>
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-ink-200">
              <th className="w-8 px-2 py-2 text-start font-medium">#</th>
              <th className="min-w-56 px-2 py-2 text-start font-medium">{t("item")}</th>
              <th className="px-2 py-2 text-start font-medium">{t("unit")}</th>
              <th className="w-28 px-2 py-2 text-end font-medium">{t("qty")}</th>
              {internal ? (
                <>
                  <th className="px-2 py-2 text-end font-medium">{t("materials")}</th>
                  <th className="px-2 py-2 text-end font-medium">{t("labor")}</th>
                </>
              ) : null}
              <th className="px-2 py-2 text-end font-medium">{t("unitPrice")}</th>
              <th className="px-2 py-2 text-end font-medium">{t("total")}</th>
              {internal ? <th className="min-w-36 px-2 py-2 text-start font-medium">{t("contractor")}</th> : null}
              <th className="w-10 px-2 py-2">
                <span className="sr-only">{tc("actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {section.lines.map((l, i) => (
              <LineRow
                key={l.id}
                line={l}
                index={i}
                allLines={section.lines}
                sectionId={section.id}
                onOverride={onOverride}
              />
            ))}
            {section.lines.length === 0 && !editable ? (
              <tr>
                <td colSpan={cols} className="px-4 py-6 text-center text-ink-400">
                  {t("emptySection")}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {editable ? <AddLineRow sectionId={section.id} /> : null}
    </section>
  );
}

function LineRow({
  line,
  index,
  allLines,
  sectionId,
  onOverride,
}: {
  line: EditorLine;
  index: number;
  allLines: EditorLine[];
  sectionId: string;
  onOverride: (l: EditorLine) => void;
}) {
  const t = useTranslations("estimates.grid");
  const tf = useTranslations("estimates.flags");
  const tc = useTranslations("common");
  const { dto, mutate, editable, internal, contractors } = useEditor();
  const [qty, setQty] = useState(line.qty);
  const [noting, setNoting] = useState(false);
  // the server value changed (another edit, a paste): show it (state adjusted during render, no effect)
  const [seen, setSeen] = useState(line.qty);
  if (seen !== line.qty) {
    setSeen(line.qty);
    setQty(line.qty);
  }
  const pos = allLines.findIndex((x) => x.id === line.id);

  // a key handler commits and moves focus; the blur that follows must not commit the same value again
  const committedByKey = useRef(false);
  const commitQty = (next?: () => void) => {
    const v = normalizeNumberInput(qty);
    if (v === line.qty || v === "") {
      setQty(line.qty);
      next?.();
      return;
    }
    mutate(
      () => setQuantitiesAction({ versionId: dto.version.id, rows: [{ lineId: line.id, qty: v }] }),
      () => next?.(),
    );
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const go = (d: number) => {
      const target = allLines[pos + d];
      if (target) focusById(qtyId(target.id));
      else if (d > 0) focusById(addId(sectionId));
    };
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      committedByKey.current = true;
      commitQty(() => go(1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      committedByKey.current = true;
      commitQty(() => go(-1));
    } else if (e.key === "Escape") {
      setQty(line.qty);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      mutate(() => duplicateLineAction({ lineId: line.id }));
    } else if ((e.ctrlKey || e.metaKey) && e.key === "Delete") {
      e.preventDefault();
      if (window.confirm(t("confirmDeleteLine")))
        mutate(() => deleteLineAction({ lineId: line.id, versionId: dto.version.id }));
    }
  };

  /** Paste a column of quantities from Excel: this row and the ones below it, in one transaction. */
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    const values = text
      .split(/\r?\n/)
      .map((r) => normalizeNumberInput(r.split("\t")[0] ?? ""))
      .filter((v) => v !== "");
    if (values.length < 2) return;
    e.preventDefault();
    const rows = values.slice(0, allLines.length - pos).map((v, i) => ({ lineId: allLines[pos + i]!.id, qty: v }));
    mutate(
      () => setQuantitiesAction({ versionId: dto.version.id, rows }),
      () => toast.success(t("pasted", { n: rows.length })),
    );
  };

  return (
    <tr className={cn("hover:bg-surface-2", line.missingPrice && "bg-danger-50/40")} data-testid="estimate-line">
      <td className="px-2 py-1.5 text-ink-400 tabular">{index + 1}</td>
      <td className="px-2 py-1.5">
        <span className="text-ink-900">{line.description}</span>
        {line.clientNote ? <span className="mt-0.5 block text-xs text-ink-500">{line.clientNote}</span> : null}
        {noting ? <NoteDialog line={line} onClose={() => setNoting(false)} /> : null}
        <span className="mt-0.5 flex flex-wrap gap-1">
          {line.missingLabor && !line.overridden ? <StatusChip tone="danger">{tf("missingLabor")}</StatusChip> : null}
          {line.missingPrice && !line.missingLabor ? <StatusChip tone="danger">{tf("missingPrice")}</StatusChip> : null}
          {line.overridden ? (
            <StatusChip tone="warning" className="cursor-help">
              <span title={line.overrideReason ?? undefined}>{tf("edited")}</span>
            </StatusChip>
          ) : null}
          {line.clientSuppliedMaterials ? <StatusChip tone="info">{tf("clientSupplied")}</StatusChip> : null}
          {line.isCustom ? <StatusChip tone="neutral">{tf("custom")}</StatusChip> : null}
        </span>
      </td>
      <td className="px-2 py-1.5 text-ink-500">{line.unitName}</td>
      <td className="px-2 py-1.5 text-end">
        {editable ? (
          <Input
            id={qtyId(line.id)}
            aria-label={`${t("qty")} — ${line.description}`}
            value={qty}
            inputMode="decimal"
            dir="ltr"
            className="h-9 w-28 px-2 text-end tabular"
            onChange={(e) => setQty(e.target.value)}
            onBlur={() => {
              if (committedByKey.current) committedByKey.current = false;
              else commitQty();
            }}
            onKeyDown={onKey}
            onPaste={onPaste}
            onFocus={(e) => e.currentTarget.select()}
          />
        ) : (
          <QtyText value={line.qty} />
        )}
      </td>
      {internal ? (
        <>
          <td className="px-2 py-1.5 text-end">
            <MoneyText value={line.materialUnitCost ?? "0"} currency={false} className="text-ink-500" />
          </td>
          <td className="px-2 py-1.5 text-end">
            <MoneyText value={line.laborUnitCost ?? "0"} currency={false} className="text-ink-500" />
          </td>
        </>
      ) : null}
      <td className="px-2 py-1.5 text-end">
        {editable ? (
          <button
            type="button"
            className="rounded-control px-1.5 py-1 hover:bg-gold-50 focus-visible:outline-2 focus-visible:outline-gold-500"
            aria-label={`${t("overridePrice")} — ${line.description}`}
            onClick={() => onOverride(line)}
          >
            <MoneyText
              value={line.unitPrice}
              currency={false}
              className={line.overridden ? "text-warning-700" : undefined}
            />
          </button>
        ) : (
          <MoneyText value={line.unitPrice} currency={false} />
        )}
      </td>
      <td className="px-2 py-1.5 text-end font-medium text-ink-900">
        <MoneyText value={line.lineTotal} currency={false} />
      </td>
      {internal ? (
        <td className="px-2 py-1.5">
          {editable && !line.isCustom && line.pricingMode !== "FIXED" ? (
            <NativeSelect
              aria-label={`${t("contractor")} — ${line.description}`}
              className="h-9 min-w-36 text-sm"
              value={line.contractorId ?? ""}
              onChange={(e) =>
                mutate(() => updateLineAction({ lineId: line.id, contractorId: e.target.value || null }))
              }
            >
              <option value="">{t("noContractor")}</option>
              {contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          ) : (
            <span className="text-ink-500">{line.contractorName ?? "—"}</span>
          )}
        </td>
      ) : null}
      <td className="px-2 py-1.5 text-end">
        {editable ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${tc("actions")} — ${line.description}`}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onOverride(line)}>
                <Pencil aria-hidden />
                {t("overridePrice")}
              </DropdownMenuItem>
              {!line.isCustom && line.pricingMode !== "FIXED" ? (
                <DropdownMenuItem
                  onSelect={() =>
                    mutate(() =>
                      updateLineAction({ lineId: line.id, clientSuppliedMaterials: !line.clientSuppliedMaterials }),
                    )
                  }
                >
                  {line.clientSuppliedMaterials ? t("officeSupplies") : t("clientSupplies")}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={() => setNoting(true)}>
                <MessageSquareText aria-hidden />
                {t("clientNote")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => mutate(() => duplicateLineAction({ lineId: line.id }))}>
                <Copy aria-hidden />
                {t("duplicate")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-danger-600"
                onSelect={() => mutate(() => deleteLineAction({ lineId: line.id, versionId: dto.version.id }))}
              >
                <Trash2 aria-hidden />
                {t("deleteLine")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </td>
    </tr>
  );
}

/** Item search + quantity; Enter adds the line and returns to the search for the next one. */
function AddLineRow({ sectionId }: { sectionId: string }) {
  const t = useTranslations("estimates.grid");
  const tc = useTranslations("common");
  const { dto, mutate } = useEditor();
  const [item, setItem] = useState<ItemOption | null>(null);
  const [qty, setQty] = useState("");
  const [bundles, setBundles] = useState<{
    lineId: string;
    items: { itemId: string; nameAr: string; qty: string; unitName: string }[];
  } | null>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const search = useCallback(async (q: string): Promise<ItemOption[]> => {
    const r = await searchItemsAction({ q, limit: 20 });
    return r.ok ? r.data : [];
  }, []);

  const add = () => {
    const v = normalizeNumberInput(qty);
    if (!item || !v) return;
    mutate(
      () =>
        addLineAction({
          versionId: dto.version.id,
          sectionId,
          catalogItemId: item.id,
          qty: v,
          clientSuppliedMaterials: false,
        }),
      (r) => {
        setItem(null);
        setQty("");
        setBundles(r.bundles.length ? { lineId: r.lineId, items: r.bundles } : null);
        focusById(addId(sectionId));
      },
    );
  };

  return (
    <div className="border-t border-ink-200 bg-surface-2/60 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Combobox<ItemOption>
          id={addId(sectionId)}
          className="min-w-64 flex-1"
          inputClassName="h-10"
          aria-label={t("addItem")}
          placeholder={`+ ${t("addItem")}`}
          value={item}
          onChange={(v) => {
            setItem(v);
            if (v) requestAnimationFrame(() => qtyRef.current?.focus());
          }}
          search={search}
          emptyText={tc("noResults")}
          loadingText={tc("searching")}
        />
        <Input
          ref={qtyRef}
          aria-label={t("qty")}
          placeholder={t("qty")}
          value={qty}
          inputMode="decimal"
          dir="ltr"
          className="h-10 w-28 text-end tabular"
          onChange={(e) => setQty(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button variant="secondary" disabled={!item || !qty} onClick={add}>
          <Plus aria-hidden />
          {t("add")}
        </Button>
      </div>
      {bundles ? (
        <div className="mt-3 flex flex-wrap items-center gap-2" role="status">
          <Sparkles className="size-4 text-gold-700" aria-hidden />
          <span className="text-sm text-ink-700">{t("bundleHint")}</span>
          <Button
            size="sm"
            variant="gold"
            onClick={() =>
              mutate(
                () => addBundleAction({ lineId: bundles.lineId, childItemIds: bundles.items.map((b) => b.itemId) }),
                () => setBundles(null),
              )
            }
          >
            {t("addBundle", { n: bundles.items.length })}: {bundles.items.map((b) => b.nameAr).join("، ")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setBundles(null)}>
            {tc("close")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** The line's note for the client PDF ("ملاحظات"), with the company's usual sentence one tap away. */
function NoteDialog({ line, onClose }: { line: EditorLine; onClose: () => void }) {
  const t = useTranslations("estimates.grid");
  const tc = useTranslations("common");
  const { mutate, pending, materialsNote } = useEditor();
  const [note, setNote] = useState(line.clientNote ?? "");
  const save = (value: string | null) => mutate(() => setLineNoteAction({ lineId: line.id, note: value }), onClose);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("clientNote")}</DialogTitle>
        <DialogDescription>{line.description}</DialogDescription>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(note.trim() || null);
          }}
        >
          <Field id={`note-${line.id}`} label={t("clientNote")} hint={t("clientNoteHint")}>
            <Textarea
              id={`note-${line.id}`}
              rows={2}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          {materialsNote ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => setNote(materialsNote)}>
              {t("materialsNote")}
            </Button>
          ) : null}
          <div className="flex justify-between gap-2">
            {line.clientNote ? (
              <Button type="button" variant="ghost" onClick={() => save(null)}>
                {t("clearNote")}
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
    </Dialog>
  );
}
