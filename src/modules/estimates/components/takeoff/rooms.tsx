"use client";
/**
 * The rooms of the apartment: one row each with its usual sizes, the rest of what can be said about it folded. In a
 * building they stand under their floors, each with its area, and a typical floor is entered once.
 */
import { ChevronDown, Copy, Plus, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { OPENING_KINDS, ROOM_KINDS, type OpeningKind, type RoomKind } from "../../takeoff";
import {
  byFloor,
  copyOfRoom,
  fieldValue,
  floorTimes,
  foldedInvalid,
  gapsOf,
  isBlank,
  newRoom,
  openingCount,
  openingOf,
  pasteRooms,
  renamed,
  renameFloor,
  sizeValue,
  wantsOf,
  withRoom,
  wrongIn,
  type Floors,
  type Form,
  type NumberField,
  type OpeningForm,
  type RoomForm,
} from "../takeoff-model";
import { CELLS, NumberCell } from "./cells";
import { FloorCell, FloorHead, FloorNames, FloorsHint } from "./floors";

const cellId = (row: number, field: string) => `room-${row}-${field}`;
const focusCell = (row: number, field: string) =>
  requestAnimationFrame(() => document.getElementById(cellId(row, field))?.focus());
const key = () => crypto.randomUUID();

export function RoomsCard({
  rooms,
  floors,
  sums,
  upstand,
  folded,
  editable,
  change,
  onRenamed,
}: {
  rooms: RoomForm[];
  floors: Floors;
  sums: { measure: string; value: Parameters<typeof QtyText>[0]["value"] }[];
  /** The usual height of the waterproofing on the walls. */
  upstand: string;
  /** A big building: every floor but the first starts folded. */
  folded: boolean;
  editable: boolean;
  change: (f: (x: Form) => Form) => void;
  /** A room's name was changed: the lines that ask for it by name follow. */
  onRenamed: (from: string, to: string) => void;
}) {
  const t = useTranslations("estimates.takeoff");
  const tc = useTranslations("common");
  const setRooms = (f: (r: RoomForm[]) => RoomForm[]) => change((x) => ({ ...x, rooms: f(x.rooms) }));
  const levels = [...new Set(rooms.map((r) => r.level.trim()))];
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  // a wrong number is never hidden in a folded floor
  const isOpen = (level: string) =>
    levels.length < 2 ||
    (opened[level] ?? (!folded || level === levels[0])) ||
    rooms.some((r) => r.level.trim() === level && wrongIn(r));
  const show = (level: string, open = true) => setOpened((x) => ({ ...x, [level]: open }));
  // typed work that is not in the form yet: the page has something to save all the same
  const onTyping = () => change((x) => x);
  const removeRoom = (i: number) => {
    const gone = rooms[i]!;
    setRooms((xs) => xs.filter((x) => x.key !== gone.key));
    if (rooms.length > 1) focusCell(Math.min(i, rooms.length - 2), "name");
    else requestAnimationFrame(() => document.getElementById("add-room")?.focus());
    if (isBlank(gone)) return;
    toast.success(t("roomRemoved", { name: gone.nameAr.trim() || t("roomN", { n: i + 1 }) }), {
      duration: 10_000,
      action: {
        label: tc("undo"),
        onClick: () => setRooms((xs) => byFloor([...xs.slice(0, i), gone, ...xs.slice(i)])),
      },
    });
  };
  const addRoom = () => {
    show(rooms.at(-1)?.level.trim() ?? "");
    setRooms((xs) => [...xs, newRoom(key(), xs.at(-1))]);
    focusCell(rooms.length, "name");
  };
  return (
    <Card className="space-y-4" role="region" aria-labelledby="rooms-title">
      <div>
        <h2 id="rooms-title" className="font-display text-lg text-ink-900">
          {t("rooms")}
        </h2>
        {editable ? <p className="mt-1 text-sm text-ink-500">{t("pasteHint")}</p> : null}
        {editable && (levels.length > 1 || levels[0]) ? <FloorsHint /> : null}
      </div>
      {rooms.length === 0 ? (
        <EmptyState title={t("empty")} body={editable ? t("emptyBody") : undefined} />
      ) : (
        <div className="space-y-3 lg:space-y-2">
          <FloorNames names={levels.filter(Boolean)} />
          <div aria-hidden className={cn(ROW, "hidden px-3 text-xs font-medium text-ink-500 lg:grid")}>
            <span>{t("room")}</span>
            <span>{t("kind")}</span>
            {QUICK.map((f) => (
              <span key={f.name} className="text-end">
                {t(f.label)}
              </span>
            ))}
            <span />
          </div>
          <ul className="space-y-3 lg:space-y-2">
            {rooms.map((r, i) => {
              const level = r.level.trim();
              const open = isOpen(level);
              const next = rooms[i + 1];
              const times = floorTimes(floors, level);
              return (
                <Fragment key={r.key}>
                  {(levels.length > 1 || level || times > 1) && level !== rooms[i - 1]?.level.trim() ? (
                    <FloorHead
                      name={level}
                      rooms={rooms.filter((x) => x.level.trim() === level)}
                      times={times}
                      upstand={upstand}
                      open={open}
                      onOpen={levels.length > 1 ? () => show(level, !open) : null}
                      edit={
                        editable
                          ? {
                              onTyping,
                              onTimes: (n) => change((x) => ({ ...x, floors: { ...x.floors, [level]: n } })),
                              onRename: (to) => {
                                show(to, open);
                                change((x) => renameFloor(x, level, to));
                              },
                            }
                          : null
                      }
                    />
                  ) : null}
                  {open ? (
                    <RoomRow
                      room={r}
                      index={i}
                      last={i === rooms.length - 1}
                      editable={editable}
                      onTyping={onTyping}
                      onChange={(now) => {
                        // moved to a floor that is folded: it stays in sight
                        if (now.level !== r.level) show(now.level);
                        change((x) => withRoom(x, now));
                      }}
                      onPaste={(text) => {
                        const out = pasteRooms(rooms, i, text, key);
                        if (!out) return false;
                        setRooms(() => out.rooms);
                        toast.success(t("pasted", { n: out.added }));
                        return true;
                      }}
                      onEnter={(field) => {
                        if (!next) return addRoom();
                        show(next.level.trim());
                        focusCell(i + 1, field);
                      }}
                      onRenamed={onRenamed}
                      onDuplicate={() =>
                        setRooms((xs) => [...xs.slice(0, i + 1), copyOfRoom(r, key), ...xs.slice(i + 1)])
                      }
                      onRemove={() => removeRoom(i)}
                    />
                  ) : null}
                </Fragment>
              );
            })}
          </ul>
        </div>
      )}
      {editable ? (
        <Button id="add-room" variant="secondary" onClick={addRoom}>
          <Plus aria-hidden />
          {t("addRoom")}
        </Button>
      ) : null}
      <dl
        aria-label={t("sums")}
        data-testid="takeoff-sums"
        className="grid grid-cols-2 gap-3 border-t border-ink-200 pt-4 text-sm sm:grid-cols-4 lg:max-w-3xl"
      >
        {sums.map((s) => (
          <div key={s.measure}>
            <dt className="text-ink-500">{t(`measures.${s.measure}`)}</dt>
            <dd className="mt-0.5 font-medium text-ink-900">
              <QtyText value={s.value} />
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const QUICK = [
  { name: "length", label: "length" },
  { name: "width", label: "width" },
  { name: "height", label: "height" },
  { name: "doorCount", label: "doors" },
  { name: "windowCount", label: "windows" },
] as const satisfies { name: NumberField; label: string }[];
const ROW = "grid gap-2 lg:grid-cols-[minmax(11rem,1fr)_9rem_repeat(5,5.5rem)_8.5rem]";

function RoomRow({
  room: r,
  index,
  last,
  editable,
  onTyping,
  onChange,
  onPaste,
  onEnter,
  onRenamed,
  onDuplicate,
  onRemove,
}: {
  room: RoomForm;
  index: number;
  last: boolean;
  editable: boolean;
  onTyping: () => void;
  onChange: (r: RoomForm) => void;
  /** True when the pasted text was a list of rooms. */
  onPaste: (text: string) => boolean;
  onEnter: (field: string) => void;
  onRenamed: (from: string, to: string) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("estimates.takeoff");
  const [unfolded, setOpen] = useState(false);
  const nameBefore = useRef(r.nameAr);
  // a wrong number is never hidden in the folded part
  const open = unfolded || foldedInvalid(r);
  const name = r.nameAr.trim() || t("roomN", { n: index + 1 });
  const gaps = gapsOf(r);
  // identical rooms are one row: say so while the field that holds the number is folded away
  const many = Number(fieldValue("count", r.count) ?? 1) > 1 ? r.count : null;
  const drawn = fieldValue("floorArea", r.floorArea);
  const around = fieldValue("perimeter", r.perimeter);
  const own = r.openings.flatMap((o) => openingOf(o) ?? []);
  const input = (f: NumberField, label: string) => (
    <NumberCell
      id={cellId(index, f)}
      label={`${label} — ${name}`}
      wants={wantsOf(f)}
      disabled={!editable}
      value={r[f]}
      valid={fieldValue(f, r[f]) !== null}
      onChange={(v) => onChange({ ...r, [f]: v })}
      onEnter={() => onEnter(f)}
    />
  );
  const cell = (f: NumberField, label: string, hint?: string) => (
    <Field
      key={f}
      id={cellId(index, f)}
      label={<span className="text-xs font-normal text-ink-500">{label}</span>}
      hint={hint}
    >
      {input(f, label)}
    </Field>
  );
  const quick = (f: (typeof QUICK)[number]) => (
    <div key={f.name}>
      <span aria-hidden className="mb-1 block text-xs text-ink-500 lg:hidden">
        {t(f.label)}
      </span>
      {input(f.name, t(f.label))}
    </div>
  );
  return (
    <li className="rounded-panel border border-ink-200 p-3" data-testid="room-row">
      <div className={cn(ROW, "items-end")}>
        <div>
          <label htmlFor={cellId(index, "name")} className="mb-1 block text-xs text-ink-500 lg:sr-only">
            {t("room")}
          </label>
          <Input
            id={cellId(index, "name")}
            value={r.nameAr}
            disabled={!editable}
            maxLength={80}
            placeholder={t("roomPlaceholder")}
            className="h-10 px-3 pointer-coarse:h-11"
            onFocus={() => {
              nameBefore.current = r.nameAr;
            }}
            onBlur={() => onRenamed(nameBefore.current, r.nameAr)}
            onChange={(e) => onChange(renamed(r, e.target.value))}
            onPaste={(e) => {
              if (onPaste(e.clipboardData.getData("text"))) e.preventDefault();
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (last && isBlank(r)) return;
              focusCell(index, "length");
            }}
          />
        </div>
        <div>
          <label htmlFor={cellId(index, "kind")} className="mb-1 block text-xs text-ink-500 lg:sr-only">
            {t("kind")}
          </label>
          <NativeSelect
            id={cellId(index, "kind")}
            aria-label={`${t("kind")} — ${name}`}
            className="h-10 ps-3 text-sm pointer-coarse:h-11"
            value={r.kind}
            disabled={!editable}
            onChange={(e) => onChange({ ...r, kind: e.target.value as RoomKind, kindPicked: true })}
          >
            {ROOM_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className={cn(CELLS, "lg:contents")}>{QUICK.slice(0, 3).map(quick)}</div>
        <div className="flex flex-wrap items-end gap-2 lg:contents">
          <div className={cn(CELLS, "min-w-[min(100%,8.5rem)] flex-1 lg:contents")}>{QUICK.slice(3).map(quick)}</div>
          <div className="ms-auto flex items-center justify-end pointer-coarse:h-11">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-expanded={open}
              aria-label={`${open ? t("less") : t("more")} — ${name}`}
              onClick={() => setOpen(!open)}
            >
              <ChevronDown aria-hidden className={cn("transition-transform", open && "rotate-180")} />
            </Button>
            {editable ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t("duplicateRoom")} — ${name}`}
                  onClick={onDuplicate}
                >
                  <Copy aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t("removeRoom")} — ${name}`}
                  onClick={onRemove}
                >
                  <Trash2 aria-hidden />
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>
      {gaps.length || (!open && (many || drawn || around || own.length)) ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
          {gaps.map((g) => (
            <StatusChip key={g} tone="warning">
              {t(`missing.${g}`)}
            </StatusChip>
          ))}
          {many && !open ? <StatusChip tone="gold">{t("countOf", { n: many })}</StatusChip> : null}
          {drawn && !open ? <span className="tabular">{t("drawnArea", { value: drawn })}</span> : null}
          {around && !open ? <span className="tabular">{t("drawnPerimeter", { value: around })}</span> : null}
          {!own.length || open ? null : own.length > 4 ? (
            <span>{t("openingsCount", { n: own.length })}</span>
          ) : (
            own.map((o, i) => (
              <span key={i} className="tabular">
                {t.rich("openingSize", {
                  kind: t(`openingKinds.${o.kind}`),
                  n: o.count,
                  size: () => <bdi dir="ltr">{`${o.width} × ${o.height}`}</bdi>,
                })}
              </span>
            ))
          )}
        </p>
      ) : null}
      {open ? (
        <div className="mt-3 space-y-4 border-t border-ink-200 pt-3">
          <div className="phone-pair gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Field
              id={cellId(index, "level")}
              label={<span className="text-xs font-normal text-ink-500">{t("level")}</span>}
            >
              <FloorCell
                id={cellId(index, "level")}
                aria-label={`${t("level")} — ${name}`}
                disabled={!editable}
                value={r.level}
                placeholder={t("levelPlaceholder")}
                onTyping={onTyping}
                onTaken={(level) => onChange({ ...r, level })}
              />
            </Field>
            {cell("count", t("count"))}
            {cell("floorArea", t("floorArea"), t("floorAreaHint"))}
            {cell("perimeter", t("perimeter"))}
            {cell("tileHeight", t("tileHeight"), t("tileHeightHint"))}
            {cell("waterproofHeight", t("waterproofHeight"), t("waterproofHeightHint"))}
            {cell("ceilingDrop", t("ceilingDrop"))}
            {cell("wallExtra", t("wallExtra"), t("wallExtraHint"))}
            {cell("doorWidth", t("doorWidth"))}
            {cell("doorHeight", t("doorHeight"))}
            {cell("windowWidth", t("windowWidth"))}
            {cell("windowHeight", t("windowHeight"))}
            {cell("lightPoints", t("lightPoints"))}
            {cell("socketPoints", t("socketPoints"))}
            {cell("waterPoints", t("waterPoints"))}
            {cell("acUnits", t("acUnits"))}
          </div>
          <Openings
            openings={r.openings}
            room={name}
            editable={editable}
            onChange={(openings) => onChange({ ...r, openings })}
          />
        </div>
      ) : null}
    </li>
  );
}

const OPENING_FIELDS = ["count", "width", "height"] as const;

/** Doors, windows and open gaps of other sizes than the room's usual ones. */
function Openings({
  openings,
  room,
  editable,
  onChange,
}: {
  openings: OpeningForm[];
  room: string;
  editable: boolean;
  onChange: (o: OpeningForm[]) => void;
}) {
  const t = useTranslations("estimates.takeoff");
  const addId = useId();
  if (!openings.length && !editable) return null;
  const set = (o: OpeningForm, patch: Partial<OpeningForm>) =>
    onChange(openings.map((x) => (x.key === o.key ? { ...x, ...patch } : x)));
  const kindId = (o: OpeningForm) => `opening-${o.key}`;
  const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
  const add = () => {
    const o: OpeningForm = { key: key(), kind: "DOOR", count: "1", width: "", height: "" };
    onChange([...openings, o]);
    focus(kindId(o));
  };
  const remove = (i: number) => {
    onChange(openings.filter((_, at) => at !== i));
    const near = openings[i + 1] ?? openings[i - 1];
    focus(near ? kindId(near) : addId);
  };
  return (
    <fieldset className="space-y-2" disabled={!editable}>
      <legend className="text-xs text-ink-500">{t("openings")}</legend>
      <ul className="grid gap-x-6 gap-y-3 xl:grid-cols-2">
        {openings.map((o, i) => {
          const of = `${t("openingN", { n: i + 1 })} — ${room}`;
          return (
            <li
              key={o.key}
              className="grid grid-cols-[minmax(0,1fr)_2.75rem] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_14rem_2.75rem]"
            >
              <NativeSelect
                id={kindId(o)}
                aria-label={`${t("openingKind")} — ${of}`}
                className="h-10 ps-3 text-sm pointer-coarse:h-11"
                value={o.kind}
                onChange={(e) => set(o, { kind: e.target.value as OpeningKind })}
              >
                {OPENING_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`openingKinds.${k}`)}
                  </option>
                ))}
              </NativeSelect>
              <div className={cn(CELLS, "max-sm:col-span-2 max-sm:row-start-2")}>
                {OPENING_FIELDS.map((f) => (
                  <div key={f}>
                    <span aria-hidden className="mb-1 block text-xs text-ink-500">
                      {t(f)}
                    </span>
                    <NumberCell
                      label={`${t(f)} — ${of}`}
                      wants={f === "count" ? "whole" : "number"}
                      value={o[f]}
                      valid={(f === "count" ? openingCount(o[f]) : sizeValue(o[f])) !== null}
                      onChange={(v) => set(o, { [f]: v })}
                    />
                  </div>
                ))}
              </div>
              {editable ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="mb-1 max-sm:col-start-2 max-sm:row-start-1"
                  aria-label={`${t("removeOpening")} — ${of}`}
                  onClick={() => remove(i)}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {editable ? (
        <Button id={addId} type="button" variant="ghost" size="sm" onClick={add}>
          <Plus aria-hidden />
          {t("addOpening")}
        </Button>
      ) : null}
    </fieldset>
  );
}
