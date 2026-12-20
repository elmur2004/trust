"use client";
import { Copy, MessageSquareText, MoreHorizontal, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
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
type Ask = ReturnType<typeof useConfirm>[0];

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
  const [ask, confirmDialog] = useConfirm();
  return (
    <div className="space-y-4">
      {dto.sections.map((s) => (
        <SectionBlock
          key={s.id}
          section={s}
          allLines={all}
          onOverride={onOverride}
          onCustomLine={onCustomLine}
          ask={ask}
        />
      ))}
      {confirmDialog}
    </div>
  );
}

function SectionBlock({
  section,
  allLines,
  onOverride,
  onCustomLine,
  ask,
}: {
  ask: Ask;
  section: Section;
  allLines: EditorLine[];
  onOverride: (l: EditorLine) => void;
  onCustomLine: (sectionId: string) => void;
}) {
  const t = useTranslations("estimates.grid");
  const tc = useTranslations("common");
  const { dto, mutate, editable, internal } = useEditor();
  const [renaming, setRenaming] = useState(false);

  return (
    <section
      aria-label={section.titleAr}
      className="overflow-clip rounded-card bg-surface shadow-card"
      data-testid="estimate-section"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-ink-200 bg-surface-2 px-4 py-3">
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
        <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-between">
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
                  onSelect={async () => {
                    const ok =
                      section.lines.length === 0 ||
                      (await ask({
                        title: t("confirmDeleteSection", { name: section.titleAr }),
                        body: t("confirmDeleteSectionBody", { n: section.lines.length }),
                        action: t("deleteSection"),
                        danger: true,
                      }));
                    if (ok) mutate(() => deleteSectionAction({ sectionId: section.id, versionId: dto.version.id }));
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
      {section.lines.length === 0 ? (
        editable ? null : (
          <p className="px-4 py-6 text-center text-sm text-ink-500">{t("emptySection")}</p>
        )
      ) : (
        <Table
          stack
          caption={section.titleAr}
          className="table-fixed"
          style={
            { "--table-min": internal ? (editable ? "61rem" : "49rem") : "38rem", "--stack-cols": 3 } as CSSProperties
          }
        >
          {/* the same widths in every section, so prices line up down the whole estimate */}
          <colgroup>
            <col className="w-9" />
            <col />
            <col className="w-14" />
            <col className={editable ? "w-28" : "w-18"} />
            {internal ? (
              <>
                <col className="w-21" />
                <col className="w-21" />
              </>
            ) : null}
            <col className="w-24" />
            <col className="w-28" />
            {internal ? <col className={editable ? "w-38" : "w-26"} /> : null}
            {editable ? <col className="w-11" /> : null}
          </colgroup>
          <THead className="bg-surface text-xs">
            <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:whitespace-normal">
              <Th>#</Th>
              <Th>{t("item")}</Th>
              <Th>{t("unit")}</Th>
              <Th numeric>{t("qty")}</Th>
              {internal ? (
                <>
                  <Th numeric>{t("materials")}</Th>
                  <Th numeric>{t("labor")}</Th>
                </>
              ) : null}
              <Th numeric>{t("unitPrice")}</Th>
              <Th numeric>{t("total")}</Th>
              {internal ? <Th>{t("contractor")}</Th> : null}
              {editable ? (
                <Th>
                  <span className="sr-only">{tc("actions")}</span>
                </Th>
              ) : null}
            </tr>
          </THead>
          <TBody className="divide-ink-100">
            {section.lines.map((l, i) => (
              <LineRow
                key={l.id}
                line={l}
                index={i}
                allLines={section.lines}
                sectionId={section.id}
                onOverride={onOverride}
                ask={ask}
              />
            ))}
          </TBody>
        </Table>
      )}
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
  ask,
}: {
  ask: Ask;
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
  const remove = async () => {
    const ok = await ask({
      title: t("confirmDeleteLine", { name: line.description }),
      action: t("deleteLine"),
      danger: true,
    });
    if (ok) mutate(() => deleteLineAction({ lineId: line.id, versionId: dto.version.id }));
  };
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
      void remove();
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
    <Tr className={cn("[&>td]:px-2 [&>td]:py-1.5", line.missingPrice && "bg-danger-50/40")} data-testid="estimate-line">
      <Td className="text-ink-500 tabular" wideOnly>
        {index + 1}
      </Td>
      <Td lead>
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
      </Td>
      <Td className="text-ink-500" wideOnly>
        {line.unitName}
      </Td>
      <Td numeric label={`${t("qty")} (${line.unitName})`}>
        {editable ? (
          <Input
            id={qtyId(line.id)}
            aria-label={`${t("qty")} — ${line.description}`}
            value={qty}
            inputMode="decimal"
            dir="ltr"
            className="h-9 w-full px-2 text-end tabular max-sm:h-11"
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
      </Td>
      {internal ? (
        <>
          <Td numeric label={t("materials")}>
            <MoneyText value={line.materialUnitCost ?? "0"} currency={false} className="text-ink-500" />
          </Td>
          <Td numeric label={t("labor")}>
            <MoneyText value={line.laborUnitCost ?? "0"} currency={false} className="text-ink-500" />
          </Td>
        </>
      ) : null}
      <Td numeric label={t("unitPrice")}>
        {editable ? (
          <button
            type="button"
            className="-mx-1.5 rounded-lg px-1.5 py-1 underline decoration-ink-300 decoration-dotted underline-offset-4 hover:bg-gold-50 focus-visible:outline-2 focus-visible:outline-gold-500 pointer-coarse:min-h-11"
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
      </Td>
      <Td numeric className="font-medium text-ink-900" label={t("total")}>
        <MoneyText value={line.lineTotal} currency={false} />
      </Td>
      {internal ? (
        <Td full={editable} label={t("contractor")}>
          {editable && !line.isCustom && line.pricingMode !== "FIXED" ? (
            <NativeSelect
              aria-label={`${t("contractor")} — ${line.description}`}
              className="h-9 ps-2 text-sm max-sm:h-11"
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
        </Td>
      ) : null}
      {editable ? (
        <Td corner>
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
              <DropdownMenuItem className="text-danger-600" onSelect={() => void remove()}>
                <Trash2 aria-hidden />
                {t("deleteLine")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Td>
      ) : null}
    </Tr>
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
            variant="tonal"
            onClick={() =>
              mutate(
                () => addBundleAction({ lineId: bundles.lineId, childItemIds: bundles.items.map((b) => b.itemId) }),
                () => setBundles(null),
              )
            }
          >
            {t("addBundle", { n: bundles.items.length })}:{" "}
            {bundles.items.map((b) => b.nameAr).join(tc("listSeparator"))}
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
          <div className="flex flex-wrap gap-2">
            {materialsNote ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => setNote(materialsNote)}>
                {t("materialsNote")}
              </Button>
            ) : null}
            {line.clientNote ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => save(null)}>
                {t("clearNote")}
              </Button>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="submit" loading={pending}>
              {tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
