"use client";
/** The floors of a building in the list of rooms: each one's heading, and the cell that says which one a room is on. */
import { ChevronDown, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { floorsValue, gapsOf, isBlank, sumsOf, type RoomForm } from "../takeoff-model";
import { CELL, NumberCell } from "./cells";

const FLOOR_NAMES = "takeoff-floor-names";
/** The floors there are, offered wherever one is typed: the same floor in two spellings would be two. */
export const FloorNames = ({ names }: { names: string[] }) => (
  <datalist id={FLOOR_NAMES}>
    {names.map((n) => (
      <option key={n} value={n} />
    ))}
  </datalist>
);

/**
 * The floor of a room, or the name of a floor. It is taken when the cell is left: half a name is not a floor of its
 * own, and would take the number of the one it is written over.
 */
export function FloorCell({
  value,
  onTyping,
  onTaken,
  onLeft,
  className,
  ...input
}: {
  id: string;
  value: string;
  "aria-label": string;
  disabled?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
  /** Something is typed that is not taken yet. */
  onTyping: () => void;
  onTaken: (name: string) => void;
  /** Done with, taken or not; `by` the keyboard, which then stands nowhere. */
  onLeft?: (by: "key" | "blur") => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const done = useRef(false);
  const leave = (by: "key" | "blur", take = true) => {
    if (done.current) return;
    // leaving by a key takes the cell away, which leaves it once more
    done.current = by === "key" && !!onLeft;
    if (take && typed !== null && typed.trim() !== value.trim()) onTaken(typed.trim());
    setTyped(null);
    onLeft?.(by);
  };
  return (
    <Input
      {...input}
      list={FLOOR_NAMES}
      maxLength={60}
      // the list opens by typing or with the arrow keys; the browser's own arrow is drawn like nothing else here
      className={cn(CELL, "px-3 [&::-webkit-calendar-picker-indicator]:hidden!", className)}
      value={typed ?? value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setTyped(e.target.value);
        onTyping();
      }}
      onBlur={() => leave("blur")}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          leave("key");
        } else if (e.key === "Escape" && onLeft) leave("key", false);
      }}
    />
  );
}

const FLOORS_HINT = "floors-hint";
/** What the number beside a floor is for, said once above them all. */
export function FloorsHint() {
  const t = useTranslations("estimates.takeoff");
  return (
    <p id={FLOORS_HINT} className="mt-1 text-sm text-ink-500">
      {t("floor.timesHint")}
    </p>
  );
}

/** A floor's name, what one of it holds, and how many floors are like it. */
export function FloorHead({
  name,
  rooms,
  times,
  upstand,
  open,
  onOpen,
  edit,
}: {
  name: string;
  rooms: RoomForm[];
  times: number;
  upstand: string;
  open: boolean;
  /** Null when there is nothing to fold it away from. */
  onOpen: (() => void) | null;
  edit: { onTimes: (n: number) => void; onTyping: () => void; onRename: (to: string) => void } | null;
}) {
  const t = useTranslations("estimates.takeoff");
  const [typed, setTyped] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const id = useId();
  const pencil = `${id}-rename`;
  const filled = rooms.filter((r) => !isBlank(r));
  const area = sumsOf(rooms, upstand).find((s) => s.measure === "FLOOR_AREA")!.value;
  const gaps = open ? 0 : filled.filter((r) => gapsOf(r).length).length;
  const title = name || t("noLevel");
  const about = (
    <>
      {renaming ? null : <span className="font-medium text-ink-900">{title}</span>}
      <span className="text-xs text-ink-500">
        {t("floor.rooms", { n: filled.length })} · <QtyText value={area} unit="م²" />
      </span>
      {gaps ? <StatusChip tone="warning">{t("floor.incomplete", { n: gaps })}</StatusChip> : null}
    </>
  );
  return (
    <li
      data-testid="floor"
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 pt-2 text-sm",
        !open && "rounded-panel bg-surface-2 pb-2",
      )}
    >
      <div className="flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-x-1 gap-y-1">
        {renaming && edit ? (
          <FloorCell
            id={`${id}-name`}
            aria-label={t("floor.nameOf", { name: title })}
            autoFocus
            className="w-48 max-w-full"
            value={name}
            placeholder={t("levelPlaceholder")}
            onTyping={edit.onTyping}
            onTaken={edit.onRename}
            onLeft={(by) => {
              setRenaming(false);
              if (by === "key") requestAnimationFrame(() => document.getElementById(pencil)?.focus());
            }}
          />
        ) : null}
        {onOpen ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={renaming ? title : undefined}
            onClick={onOpen}
            className="flex min-h-10 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-control px-1 text-start hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-gold-500 pointer-coarse:min-h-11"
          >
            <ChevronDown aria-hidden className={cn("size-4 text-ink-500 transition-transform", open && "rotate-180")} />
            {about}
          </button>
        ) : (
          <div className="flex min-h-10 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1">{about}</div>
        )}
        {edit && !renaming ? (
          <Button
            id={pencil}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("floor.rename", { name: title })}
            onClick={() => setRenaming(true)}
          >
            <Pencil aria-hidden />
          </Button>
        ) : null}
      </div>
      {edit ? (
        <div className="flex items-center gap-2 px-1">
          <label htmlFor={id} className="text-xs text-ink-500">
            {t("floor.times")} ×
          </label>
          <NumberCell
            id={id}
            label={t("floor.timesOf", { name: title })}
            aria-describedby={FLOORS_HINT}
            wants="times"
            className="w-14"
            value={typed ?? String(times)}
            valid={!typed?.trim() || floorsValue(typed) !== null}
            onChange={(v) => {
              setTyped(v);
              const n = floorsValue(v);
              if (n) edit.onTimes(n);
            }}
            onSettled={() => setTyped(null)}
          />
        </div>
      ) : times > 1 ? (
        <span className="px-1 text-xs text-ink-500 tabular">
          {t("floor.times")} × {times}
        </span>
      ) : null}
    </li>
  );
}
