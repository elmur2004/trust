"use client";
/**
 * الحصر: the rooms of the apartment once, measure sheets for what rooms don't give, and what each line is measured
 * from. A workbook an office keeps fills all of it. Quantities are shown while typing and written when it is saved; a
 * quantity typed by hand is never touched, until another apartment takes the place of this one.
 */
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { useActionRunner } from "@/lib/actions/use-action";
import { D } from "@/lib/money";
import { tabStorage } from "@/lib/tab-storage";
import { saveTakeoffAction } from "../actions";
import { roomKey } from "../room-words";
import type { TakeoffDto } from "../work-repo";
import { floorNotes } from "./floor-notes";
import { WrongHints } from "./takeoff/cells";
import { ReadReport, ReadTakeoff, takeHandedOver, type HandedOver } from "./takeoff/import";
import { RoomsCard } from "./takeoff/rooms";
import { RulesCard, type SheetOption } from "./takeoff/rules";
import { SheetsCard } from "./takeoff/sheets";
import {
  followRename,
  fromDraft,
  holdsWork,
  invalidAt,
  isBlank,
  isByHand,
  measuredLines,
  mergeImport,
  ownDoorApart,
  quantitiesOf,
  ruleForms,
  startForm,
  suggestionsFor,
  sumsOf,
  toDraft,
  toInput,
  type Form,
  type RuleForm,
} from "./takeoff-model";

const key = () => crypto.randomUUID();
/** From this many rooms on, a building opens with its floors folded. */
const MANY_ROOMS = 40;

export function TakeoffScreen({
  data,
  linesHref,
  isTemplate,
}: {
  data: TakeoffDto;
  linesHref: string;
  isTemplate: boolean;
}) {
  const t = useTranslations("estimates.takeoff");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [form, setForm] = useState(() => startForm(data));
  const [seen, setSeen] = useState(data);
  const [dirty, setDirty] = useState(false);
  const [openSheet, setOpenSheet] = useState<string | null>(null);
  const [folded, setFolded] = useState(() => data.rooms.length > MANY_ROOMS);
  const [report, setReport] = useState<
    (Pick<ComponentProps<typeof ReadReport>, "read" | "linked" | "replaced"> & { before: Form | null }) | null
  >(null);
  if (seen !== data) {
    // saved, or the page was refreshed: what the server holds now is what is shown (typed work is never thrown away)
    setSeen(data);
    if (!dirty) setForm(startForm(data));
  }
  const { rooms, sheets, rules, upstand } = form;
  const saved = useMemo(() => ruleForms(data), [data]);
  const change = useCallback((f: (x: Form) => Form) => {
    setDirty(true);
    setForm(f);
  }, []);
  const setRule = useCallback(
    (id: string, patch: Partial<RuleForm>) =>
      change((x) => ({ ...x, rules: { ...x.rules, [id]: { ...x.rules[id]!, ...patch } } })),
    [change],
  );

  /** What a file holds goes in the form, and the lines nobody tied yet are tied to it. */
  const take = (read: HandedOver, on: Form, replace: boolean, undo: boolean) => {
    const merged = ownDoorApart(data, mergeImport(on, read.file, key, replace), key);
    const links = suggestionsFor(data, merged);
    setDirty(true);
    setFolded(merged.rooms.length > MANY_ROOMS);
    setForm({ ...merged, rules: { ...merged.rules, ...links } });
    setReport({
      read,
      linked: Object.keys(links).length,
      replaced: replace ? { byHand: Object.values(on.rules).filter(isByHand).length, area: data.unitArea } : null,
      before: undo ? on : null,
    });
    requestAnimationFrame(() => window.scrollTo({ top: 0 }));
  };

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // leaving for another page of the app keeps the typed work in this tab, and coming back brings it up again
  const draftKey = `takeoff:${data.versionId}`;
  const restore = useEffectEvent(() => {
    if (!data.editable) return;
    // the file the estimate was started with
    const read = takeHandedOver(data.versionId);
    if (read) return take(read, form, false, false);
    const kept = fromDraft(data, tabStorage.get(draftKey));
    if (!kept) return;
    setForm(kept);
    setDirty(true);
    toast.info(t("restored"));
  });
  useEffect(() => {
    const later = setTimeout(() => restore());
    return () => clearTimeout(later);
  }, []);
  useEffect(() => {
    if (dirty) tabStorage.set(draftKey, toDraft(data, form));
  }, [dirty, draftKey, data, form]);

  // the figures follow the typing without holding it up
  const late = useDeferredValue(form);
  const measured = useMemo(() => measuredLines(data), [data]);
  const naming = useMemo(
    () => ({ room: (n: number) => t("roomN", { n }), sheet: (n: number) => t("sheets.sheetN", { n }) }),
    [t],
  );
  const computed = useMemo(
    () => quantitiesOf(late, data.unitArea, measured, naming.room),
    [late, data.unitArea, measured, naming],
  );
  const lines = useMemo(() => data.sections.flatMap((s) => s.lines), [data]);
  const changes = lines.filter((l) => {
    const q = computed[l.id];
    return q && !rules[l.id]!.manual && !D(q).eq(D(l.qty));
  }).length;
  const suggestions = useMemo(() => suggestionsFor(data, late), [data, late]);
  const suggested = Object.keys(suggestions).length;
  const notes = useMemo(() => floorNotes(data, late), [data, late]);
  const sheetOptions = useMemo(
    (): SheetOption[] =>
      late.sheets.map((s) => ({
        key: s.key,
        name: s.nameAr.trim() || t("sheets.untitled"),
        unitCode: s.unitCode,
        unitName: data.units.find((u) => u.code === s.unitCode)?.nameAr ?? s.unitCode,
      })),
    [late.sheets, data.units, t],
  );
  const roomNames = useMemo(() => {
    const names = late.rooms.filter((r) => !isBlank(r) && r.nameAr.trim()).map((r) => r.nameAr.trim());
    return [...new Map(names.map((n) => [roomKey(n), n])).values()];
  }, [late.rooms]);
  const usedBy = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const l of lines) {
      const sheet = late.rules[l.id]?.sheet;
      if (sheet) out.set(sheet, [...(out.get(sheet) ?? []), l.description]);
    }
    return out;
  }, [lines, late.rules]);

  const input = toInput(form, saved, naming);
  const invalid = invalidAt(form);
  const invalidName =
    invalid?.in === "room"
      ? rooms[invalid.index]!.nameAr.trim() || t("roomN", { n: invalid.index + 1 })
      : invalid?.in === "sheet"
        ? `${sheets[invalid.index]!.nameAr.trim() || t("sheets.untitled")} · ${t("sheets.rowN", { n: invalid.row + 1 })}`
        : invalid?.in === "line"
          ? (lines.find((l) => l.id === invalid.id)?.description ?? "")
          : t("upstand");
  const goToInvalid = () => {
    if (invalid?.in === "sheet") setOpenSheet(sheets[invalid.index]!.key);
    requestAnimationFrame(() => document.querySelector<HTMLElement>("main [aria-invalid=true]")?.focus());
  };
  const save = () =>
    input &&
    run(
      () => saveTakeoffAction({ versionId: data.versionId, expectedRevision: data.editRevision, ...input }),
      (r) => {
        setDirty(false);
        setReport(null);
        tabStorage.remove(draftKey);
        toast.success(t("saved", { n: r.changed }));
        if (r.zero) toast.warning(t("zero", { n: r.zero }), { duration: 12_000 });
        router.refresh();
      },
      { inline: true },
    );

  return (
    <div className="space-y-6" aria-busy={pending || undefined}>
      <WrongHints />
      {report ? (
        <ReadReport
          read={report.read}
          linked={report.linked}
          replaced={report.replaced}
          onUndo={
            report.before &&
            (() => {
              setForm(report.before!);
              setReport(null);
            })
          }
          onClose={() => setReport(null)}
        />
      ) : data.editable ? (
        <ReadTakeoff
          prominent={!holdsWork(form)}
          holdsWork={() => holdsWork(form)}
          onRead={(read, replace) => take(read, form, replace, true)}
        />
      ) : null}

      <RoomsCard
        rooms={rooms}
        floors={form.floors}
        sums={sumsOf(late.rooms, late.upstand, late.floors)}
        upstand={late.upstand}
        folded={folded}
        editable={data.editable}
        change={change}
        onRenamed={(from, to) => setForm((x) => followRename(x, from, to))}
      />
      {sheets.length || data.editable ? (
        <SheetsCard
          sheets={sheets}
          units={data.units}
          usedBy={usedBy}
          open={openSheet}
          onOpen={setOpenSheet}
          editable={data.editable}
          change={change}
        />
      ) : null}
      <RulesCard
        data={data}
        rules={rules}
        saved={saved}
        computed={computed}
        sheets={sheetOptions}
        rooms={roomNames}
        notes={notes.lines}
        bare={notes.bare}
        upstand={upstand}
        suggestions={suggested}
        linesHref={linesHref}
        isTemplate={isTemplate}
        onUpstand={(v) => change((x) => ({ ...x, upstand: v }))}
        onRule={setRule}
        onSuggest={() => {
          change((x) => ({ ...x, rules: { ...x.rules, ...suggestions } }));
          toast.success(t("suggested", { n: suggested }), { duration: 8000 });
        }}
      />

      {data.editable ? (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-panel bg-ink-950 px-4 py-3 text-cream shadow-raised">
          <p className="min-w-0 flex-1 basis-32 text-sm" role="status">
            {dirty && invalid
              ? t("invalid", { name: invalidName, how: t(`wrong.${invalid.why}`) })
              : changes
                ? t("changes", { n: changes })
                : dirty
                  ? t("unsaved")
                  : t(holdsWork(form) ? "upToDate" : "empty")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {dirty && invalid ? (
              <Button variant="ghost" wrap className="text-cream hover:bg-ink-900" onClick={goToInvalid}>
                {t("goToInvalid")}
              </Button>
            ) : null}
            <Button variant="gold" wrap loading={pending} disabled={!input || !dirty} onClick={save}>
              {t("save")}
            </Button>
          </div>
          {error ? (
            <div className="w-full">
              <InlineError error={error} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
