"use client";
/** Reading a take-off workbook: sending it, what was found in it, and handing it to the take-off page. */
import { FileSpreadsheet, TriangleAlert, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { FileName } from "@/components/trust/file-name";
import { InlineError } from "@/components/trust/inline-error";
import { QtyText } from "@/components/trust/money-text";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Card } from "@/components/ui/skeleton";
import { useErrorText, type ActionFailure } from "@/lib/actions/use-action";
import { tabStorage } from "@/lib/tab-storage";
import type { ParsedEstimate, ImportedLine } from "../../import/parse";
import type { TakeoffFile } from "../../import/takeoff-parse";
import { sheetQty } from "../../takeoff";

/** What /api/estimates/import answers. */
export interface EstimatePreview {
  sheets: { name: string; lines: number }[];
  sheet: string;
  lines: (ImportedLine & { known: boolean })[];
  skipped: ParsedEstimate["skipped"];
  unknownUnits: string[];
  units: { code: string; nameAr: string }[];
  canAddToCatalog: boolean;
}
export interface ReadFile {
  kind: "ESTIMATE" | "TAKEOFF";
  estimate: EstimatePreview | null;
  takeoff: TakeoffFile | null;
}

/** Sends a workbook to be read (or an estimate in it to be written); the error comes back as text to show. */
export function useWorkbook() {
  const te = useTranslations("errors");
  const errorText = useErrorText();
  return async <T,>(file: File, fields: Record<string, string> = {}): Promise<{ data: T } | { error: string }> => {
    const fd = new FormData();
    fd.set("file", file);
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    try {
      const body = (await (await fetch("/api/estimates/import", { method: "POST", body: fd })).json()) as
        { ok: true; data: T } | ActionFailure;
      return body.ok ? { data: body.data } : { error: errorText(body) };
    } catch {
      return { error: te("OFFLINE") };
    }
  };
}

/** A take-off read before its estimate was made: the new estimate's take-off page takes it from here. */
export interface HandedOver {
  name: string;
  file: TakeoffFile;
}
const handKey = (versionId: string) => `takeoff-file:${versionId}`;
export const handOver = (versionId: string, x: HandedOver) => tabStorage.set(handKey(versionId), JSON.stringify(x));
export function takeHandedOver(versionId: string): HandedOver | null {
  const text = tabStorage.get(handKey(versionId));
  if (!text) return null;
  tabStorage.remove(handKey(versionId));
  try {
    return JSON.parse(text) as HandedOver;
  } catch {
    return null;
  }
}

/** What the file says against itself: its totals that we add up again, then the figures typed over their sizes. */
function Checks({ checks, taken }: { checks: TakeoffFile["checks"]; taken: "OURS" | "FILE" }) {
  const t = useTranslations("estimates.takeoff.file");
  const mine = checks.filter((c) => c.taken === taken);
  if (!mine.length) return null;
  const ours = taken === "OURS";
  const used = (value: string) => <QtyText value={value} className="font-medium" />;
  const other = (value: string) => <QtyText value={value} className="text-ink-500 line-through" />;
  return (
    <div>
      <p className="flex gap-2 font-medium text-warning-700">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>{t(ours ? "checks" : "typed", { n: mine.length })}</span>
      </p>
      <p className="mt-1 text-ink-700">{t(ours ? "checksHint" : "typedHint")}</p>
      <ul className="mt-2 space-y-1.5 text-ink-900">
        {mine.map((c, i) => (
          <li key={i}>
            {t.rich(ours ? "check" : "typedRow", {
              tab: c.tab,
              what: c.what,
              file: () => (ours ? other : used)(c.file),
              ours: () => (ours ? used : other)(c.ours),
            })}
            {c.places?.length ? <span className="block text-ink-500">{c.places.join("، ")}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "4 rooms and 1 sheet": what a file holds; what it has none of goes unsaid. */
export function useFound() {
  const t = useTranslations("estimates.takeoff.file");
  const format = useFormatter();
  return ({ rooms, sheets }: TakeoffFile) => {
    const some = [
      rooms.length ? t("rooms", { n: rooms.length }) : "",
      sheets.length ? t("sheets", { n: sheets.length }) : "",
    ];
    return format.list(some.filter(Boolean));
  };
}

/** Rooms, sheets, what the file adds up wrongly, and what was left out of it. */
export function FoundInFile({ file, children }: { file: TakeoffFile; children?: React.ReactNode }) {
  const t = useTranslations("estimates.takeoff.file");
  const found = useFound();
  const skipped = file.skipped.filter((s) => !s.hidden);
  return (
    <div className="space-y-3">
      <p className="font-display text-lg text-ink-900" data-testid="takeoff-found">
        {t("found", { what: found(file) })}
      </p>
      {children}
      {file.checks.length ? (
        <div className="space-y-4 rounded-panel bg-warning-50 p-4 text-sm">
          <Checks checks={file.checks} taken="OURS" />
          <Checks checks={file.checks} taken="FILE" />
        </div>
      ) : null}
      {file.sheets.length ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm text-ink-700">{t("list")}</summary>
          <ul className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
            {file.sheets.map((s) => (
              <li key={s.nameAr} className="flex items-baseline justify-between gap-3 border-b border-ink-100 py-1">
                <span className="min-w-0 text-ink-900">{s.nameAr}</span>
                <QtyText value={sheetQty(s.rows, s.unitCode)} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {file.left.length ? (
        <div className="text-sm text-ink-700">
          <p>{t("left")}</p>
          <ul className="mt-1 space-y-1">
            {file.left.map((x, i) => (
              <li key={i}>
                {x.tab} · {x.what}: <QtyText value={x.file} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {file.repeated.length ? (
        <p className="text-xs text-ink-500">{t("repeated", { tabs: file.repeated.join(" · ") })}</p>
      ) : null}
      {skipped.length ? (
        <p className="text-xs text-ink-500">{t("skipped", { tabs: skipped.map((s) => s.tab).join(" · ") })}</p>
      ) : null}
    </div>
  );
}

const READ_BUTTON = "read-takeoff";

/** "اقرا ملف حصر" on the take-off page: beside work that is there already it asks whether to replace it. */
export function ReadTakeoff({
  prominent,
  holdsWork,
  onRead,
}: {
  prominent: boolean;
  holdsWork: () => boolean;
  onRead: (x: HandedOver, replace: boolean) => void;
}) {
  const t = useTranslations("estimates.takeoff.file");
  const tc = useTranslations("common");
  const found = useFound();
  const send = useWorkbook();
  const picker = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<HandedOver | null>(null);
  const read = async (file: File) => {
    setReading(true);
    setError(null);
    const r = await send<ReadFile>(file);
    setReading(false);
    if ("error" in r) return setError(r.error);
    if (!r.data.takeoff) return setError(t("none"));
    const x = { name: file.name, file: r.data.takeoff };
    if (holdsWork()) setWaiting(x);
    else onRead(x, false);
  };
  const choose = (replace: boolean) => {
    onRead(waiting!, replace);
    setWaiting(null);
  };
  return (
    <Card className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3" aria-busy={reading || undefined}>
      <div className="max-w-prose min-w-0 flex-1 basis-64">
        <h2 className="font-display text-lg text-ink-900">{t("title")}</h2>
        <p className="mt-1 text-sm text-ink-500">{t("hint")}</p>
      </div>
      <input
        ref={picker}
        type="file"
        accept=".xlsx"
        className="sr-only"
        tabIndex={-1}
        aria-label={t("pick")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void read(file);
        }}
      />
      <Button
        id={READ_BUTTON}
        variant={prominent ? "primary" : "secondary"}
        loading={reading}
        onClick={() => picker.current?.click()}
      >
        <FileSpreadsheet aria-hidden />
        {t("pick")}
      </Button>
      {error ? (
        <div className="w-full">
          <InlineError error={error} />
        </div>
      ) : null}
      <Dialog open={!!waiting} onOpenChange={(o) => !o && setWaiting(null)}>
        {waiting ? (
          <DialogContent closeLabel={tc("close")}>
            <DialogTitle>{t("existing")}</DialogTitle>
            <DialogDescription>{t("existingHint", { what: found(waiting.file) })}</DialogDescription>
            <div className="mt-6 grid gap-2">
              <Button wrap onClick={() => choose(true)}>
                {t("replace")}
              </Button>
              <Button wrap variant="secondary" onClick={() => choose(false)}>
                {t("add")}
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </Card>
  );
}

/** After reading: what came in, what was linked, and a way back. It takes the place of the button, and its focus. */
export function ReadReport({
  read,
  linked,
  replaced,
  onUndo,
  onClose,
}: {
  read: HandedOver;
  linked: number;
  /** In place of another unit: how many lines had figures typed for that one, and its area in the estimate's details. */
  replaced: { byHand: number; area: string | null } | null;
  onUndo: (() => void) | null;
  onClose: () => void;
}) {
  const t = useTranslations("estimates.takeoff.file");
  const tc = useTranslations("common");
  const region = useRef<HTMLElement>(null);
  useEffect(() => region.current?.focus({ preventScroll: true }), []);
  const leave = (then: () => void) => () => {
    then();
    requestAnimationFrame(() => document.getElementById(READ_BUTTON)?.focus());
  };
  return (
    <Card
      ref={region}
      tabIndex={-1}
      className="relative border-gold-500 outline-none"
      role="region"
      aria-label={t("report")}
      data-testid="takeoff-report"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="absolute end-3 top-3"
        aria-label={tc("close")}
        onClick={leave(onClose)}
      >
        <X aria-hidden />
      </Button>
      <p className="pe-10 text-sm text-ink-500">
        <FileName name={read.name} />
      </p>
      <FoundInFile file={read.file}>
        <p className="text-sm text-ink-700">{t("linked", { n: linked })}</p>
        {replaced?.byHand ? <p className="text-sm text-ink-700">{t("byHand", { n: replaced.byHand })}</p> : null}
        {replaced?.area ? (
          <p className="text-sm text-ink-700">
            {t.rich("oldArea", { area: () => <QtyText value={replaced.area!} unit="م²" /> })}
          </p>
        ) : null}
      </FoundInFile>
      {onUndo ? (
        <div className="mt-3">
          <Button type="button" variant="ghost" size="sm" onClick={leave(onUndo)}>
            {t("undo")}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
