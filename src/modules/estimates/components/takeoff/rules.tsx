"use client";
/** What each line of the estimate is measured from: a measure of the rooms or the total of a sheet, times a factor. */
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { memo, useState, type CSSProperties } from "react";
import { EmptyState } from "@/components/trust/empty-state";
import { QtyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { D } from "@/lib/money";
import { cn } from "@/lib/utils";
import { roomKey } from "../../room-words";
import { MEASURES, ROOM_KINDS, type Measure, type RoomKind } from "../../takeoff";
import type { TakeoffDto } from "../../work-repo";
import type { FloorNote } from "../floor-notes";
import {
  extraValue,
  factorValue,
  isByRooms,
  namesNowhere,
  NOT_LINKED,
  sameRule,
  upstandValue,
  type RuleForm,
} from "../takeoff-model";
import { NumberCell } from "./cells";

type Line = TakeoffDto["sections"][number]["lines"][number];
export interface SheetOption {
  key: string;
  name: string;
  unitCode: string;
  unitName: string;
}
const SHOW = ["all", "open", "changed", "check"] as const;
type Show = (typeof SHOW)[number];
/** A note about a building's floors names the first few rooms. */
const FEW_ROOMS = 3;

export function RulesCard({
  data,
  rules,
  saved,
  computed,
  sheets,
  rooms,
  notes,
  bare,
  upstand,
  suggestions,
  linesHref,
  isTemplate,
  onUpstand,
  onRule,
  onSuggest,
}: {
  data: TakeoffDto;
  rules: Record<string, RuleForm>;
  saved: Record<string, RuleForm>;
  computed: Record<string, string | null>;
  sheets: SheetOption[];
  /** The names of the rooms, each once. */
  rooms: string[];
  notes: Map<string, FloorNote>;
  /** Rooms whose floor is in no line. */
  bare: string[];
  upstand: string;
  suggestions: number;
  linesHref: string;
  isTemplate: boolean;
  onUpstand: (v: string) => void;
  onRule: (id: string, patch: Partial<RuleForm>) => void;
  onSuggest: () => void;
}) {
  const t = useTranslations("estimates.takeoff");
  const tc = useTranslations("common");
  const [show, setShow] = useState<Show>("all");
  // the lines a filter found when it was picked: one stays in sight while it is being put right
  const [found, setFound] = useState<ReadonlySet<string>>(new Set());
  const lines = data.sections.flatMap((s) => s.lines);
  const differs = (l: Line) => {
    const q = computed[l.id] ?? null;
    return q !== null && !rules[l.id]!.manual && !D(q).eq(D(l.qty));
  };
  const is: Record<Show, (l: Line) => boolean> = {
    all: () => true,
    open: (l) => !rules[l.id]!.measure,
    changed: (l) => differs(l) || !sameRule(rules[l.id]!, saved[l.id]!),
    check: (l) => {
      const [rule, note] = [rules[l.id]!, notes.get(l.id)];
      const qty = rule.manual ? l.qty : (computed[l.id] ?? l.qty);
      return D(qty).isZero() || (!!note && note.is !== "elsewhere") || namesNowhere(rule, rooms).length > 0;
    },
  };
  const count = (x: Show) => lines.filter(is[x]).length;
  const said = ({ is: what, rooms: of }: { is: FloorNote["is"] | "bare"; rooms: string[] }) => {
    const more = of.length - FEW_ROOMS;
    const names = of.slice(0, FEW_ROOMS).join(tc("listSeparator"));
    return t(`floor.${what}`, { rooms: more > 0 ? t("floor.more", { rooms: names, n: more }) : names });
  };
  // a factor that is not a number is never filtered out of sight: it keeps the page from being saved
  const wrong = (l: Line) => factorValue(rules[l.id]!.factor) === null || extraValue(rules[l.id]!.extra) === null;
  const shown = data.sections
    .map((s) => ({ ...s, lines: s.lines.filter((l) => is[show](l) || found.has(l.id) || wrong(l)) }))
    .filter((s) => s.lines.length);
  return (
    <Card className="space-y-4" role="region" aria-labelledby="rules-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-prose">
          <h2 id="rules-title" className="font-display text-lg text-ink-900">
            {t("rules")}
          </h2>
          <p className="mt-1 text-sm text-ink-500">{t("rulesHint")}</p>
        </div>
        {data.editable && suggestions ? (
          <Button variant="tonal" onClick={onSuggest}>
            <Sparkles aria-hidden />
            {t("suggest", { n: suggestions })}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <Field id="upstand" label={t("upstand")} hint={t("upstandHint")} className="w-56">
          <NumberCell
            id="upstand"
            label={t("upstand")}
            className="h-11 px-4 text-start"
            disabled={!data.editable}
            wants="upstand"
            value={upstand}
            valid={upstandValue(upstand) !== null}
            onChange={onUpstand}
          />
        </Field>
        {isTemplate ? null : (
          <p className="pb-1 text-sm text-ink-500">
            {data.unitArea ? t("unitArea", { area: data.unitArea }) : t("noUnitArea")}
          </p>
        )}
      </div>
      {lines.length === 0 ? (
        <EmptyState
          title={t("noLines")}
          action={
            <Button asChild variant="secondary">
              <Link href={linesHref}>{t("goLines")}</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div role="status" className={bare.length ? undefined : "sr-only"}>
            {bare.length ? (
              <StatusChip tone="warning" wrap>
                {said({ is: "bare", rooms: bare })}
              </StatusChip>
            ) : null}
          </div>
          <div role="group" aria-label={t("show.label")} className="flex flex-wrap gap-1">
            {SHOW.filter((x) => x !== "check" || show === x || count(x)).map((x) => (
              <Button
                key={x}
                type="button"
                size="sm"
                variant={show === x ? "primary" : "ghost"}
                aria-pressed={show === x}
                onClick={() => {
                  setShow(x);
                  setFound(new Set(lines.filter(is[x]).map((l) => l.id)));
                }}
              >
                {t(`show.${x}`, { n: count(x) })}
              </Button>
            ))}
          </div>
          {shown.length ? (
            <fieldset disabled={!data.editable} className="space-y-4">
              <legend className="sr-only">{t("rules")}</legend>
              {shown.map((s) => (
                <section
                  key={s.id}
                  aria-label={s.titleAr}
                  className="overflow-clip rounded-panel border border-ink-200"
                >
                  <h3 className="border-b border-ink-200 bg-surface-2 px-4 py-2.5 text-sm font-medium text-ink-900">
                    {s.titleAr}
                  </h3>
                  <Table
                    stack
                    caption={s.titleAr}
                    className="table-fixed"
                    style={{ "--table-min": "58rem", "--stack-cols": 2 } as CSSProperties}
                  >
                    <colgroup>
                      <col />
                      <col className="w-56" />
                      <col className="w-40" />
                      <col className="w-22" />
                      <col className="w-22" />
                      <col className="w-26" />
                      <col className="w-36" />
                    </colgroup>
                    <THead className="bg-surface text-xs">
                      <tr className="[&>th]:px-2 [&>th]:py-2">
                        <Th>{t("line")}</Th>
                        <Th>{t("measure")}</Th>
                        <Th>{t("inRooms")}</Th>
                        <Th numeric>{t("factor")}</Th>
                        <Th numeric>{t("extra")}</Th>
                        <Th numeric>{t("current")}</Th>
                        <Th numeric>{t("computed")}</Th>
                      </tr>
                    </THead>
                    <TBody>
                      {s.lines.map((l) => {
                        const note = notes.get(l.id);
                        return (
                          <RuleRow
                            key={l.id}
                            line={l}
                            rule={rules[l.id]!}
                            changed={!sameRule(rules[l.id]!, saved[l.id]!)}
                            computed={computed[l.id] ?? null}
                            note={note ? said(note) : null}
                            warns={!!note && note.is !== "elsewhere"}
                            sheets={sheets}
                            rooms={rooms}
                            onChange={onRule}
                          />
                        );
                      })}
                    </TBody>
                  </Table>
                </section>
              ))}
            </fieldset>
          ) : (
            <p className="py-6 text-center text-sm text-ink-500">{t(`show.none.${show}`)}</p>
          )}
        </>
      )}
    </Card>
  );
}

const SHEET = "sheet:";

const RuleRow = memo(function RuleRow({
  line: l,
  rule,
  changed,
  computed,
  note,
  warns,
  sheets,
  rooms,
  onChange,
}: {
  line: Line;
  rule: RuleForm;
  changed: boolean;
  computed: string | null;
  /** What is to be said of the floor it tiles, and whether it is a mistake to look at. */
  note: string | null;
  warns: boolean;
  sheets: SheetOption[];
  rooms: string[];
  onChange: (id: string, patch: Partial<RuleForm>) => void;
}) {
  const t = useTranslations("estimates.takeoff");
  const linked = rule.measure !== null;
  const zero = computed !== null && D(computed).isZero();
  const differs = computed !== null && !rule.manual && !D(computed).eq(D(l.qty));
  const pick = (v: string) => {
    if (!v) onChange(l.id, NOT_LINKED);
    else if (v.startsWith(SHEET))
      onChange(l.id, { measure: "SHEET", sheet: v.slice(SHEET.length), rooms: [], names: [] });
    else onChange(l.id, { measure: v as Measure, sheet: null });
  };
  // a sheet in the line's own unit is the likely one; another takes a factor (metres of a neck × its height)
  const [own, other] = [
    sheets.filter((s) => s.unitCode === l.unitCode),
    sheets.filter((s) => s.unitCode !== l.unitCode),
  ];
  return (
    <Tr className="[&>td]:px-2 [&>td]:py-2" data-testid="rule-row">
      <Td lead>
        <span className="line-clamp-3 text-ink-900" title={l.description}>
          {l.description}
        </span>
        <span className="text-xs text-ink-500">{l.unitName}</span>
      </Td>
      <Td full label={t("measure")}>
        <NativeSelect
          aria-label={`${t("measure")} — ${l.description}`}
          aria-describedby={note ? `floor-${l.id}` : undefined}
          className={cn("h-10 ps-3 text-sm pointer-coarse:h-11", changed && "border-gold-500")}
          value={rule.measure === "SHEET" ? `${SHEET}${rule.sheet}` : (rule.measure ?? "")}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">{t("notLinked")}</option>
          {sheets.length ? (
            <optgroup label={t("sheets.title")}>
              {[...own, ...other].map((s) => (
                <option key={s.key} value={`${SHEET}${s.key}`}>
                  {s.name} ({s.unitName})
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label={t("fromRooms")}>
            {MEASURES.map((m) => (
              <option key={m} value={m}>
                {t(`measures.${m}`)}
              </option>
            ))}
          </optgroup>
        </NativeSelect>
        {note ? (
          <div id={`floor-${l.id}`} className="mt-1.5 text-xs text-ink-500">
            {warns ? (
              <StatusChip tone="warning" wrap>
                {note}
              </StatusChip>
            ) : (
              note
            )}
          </div>
        ) : null}
      </Td>
      <Td full label={t("inRooms")}>
        {isByRooms(rule) ? (
          <RoomsOfRule line={l} rule={rule} rooms={rooms} onChange={onChange} />
        ) : (
          <span className="text-ink-500">—</span>
        )}
      </Td>
      {(["factor", "extra"] as const).map((f) => (
        <Td key={f} numeric label={t(f)}>
          {linked ? (
            <NumberCell
              label={`${t(f)} — ${l.description}`}
              className="w-full"
              wants={f === "factor" ? "factor" : "number"}
              value={rule[f]}
              valid={(f === "factor" ? factorValue(rule.factor) : extraValue(rule.extra)) !== null}
              onChange={(v) => onChange(l.id, { [f]: v })}
            />
          ) : (
            <span className="text-ink-500">—</span>
          )}
        </Td>
      ))}
      <Td numeric label={t("current")} className="text-ink-500">
        <QtyText value={l.qty} />
      </Td>
      <Td numeric label={t("computed")} className="font-medium text-ink-900">
        {computed === null ? (
          <span className="font-normal text-ink-500">—</span>
        ) : (
          <span className={cn(rule.manual && "font-normal text-ink-500 line-through", zero && "text-warning-700")}>
            <QtyText value={computed} />
          </span>
        )}
        {linked && (differs || rule.manual) ? (
          <label className="mt-1 flex items-center gap-1.5 text-xs font-normal whitespace-normal text-ink-700 pointer-coarse:min-h-11">
            <Checkbox
              aria-label={`${t("keepTyped")} — ${l.description}`}
              checked={rule.manual}
              onChange={(e) => onChange(l.id, { manual: e.target.checked })}
            />
            {t("keepTyped")}
          </label>
        ) : null}
      </Td>
    </Tr>
  );
});

/** Every room, the rooms of some kinds, or rooms by their names ("حمام الماستر" alone). */
function RoomsOfRule({
  line: l,
  rule,
  rooms,
  onChange,
}: {
  line: Line;
  rule: RuleForm;
  rooms: string[];
  onChange: (id: string, patch: Partial<RuleForm>) => void;
}) {
  const t = useTranslations("estimates.takeoff");
  const tc = useTranslations("common");
  const asked = new Set(rule.names.map(roomKey));
  const nowhere = namesNowhere(rule, rooms);
  const list = (kinds: readonly RoomKind[]) => kinds.map((k) => t(`kinds.${k}`));
  const others = ROOM_KINDS.filter((k) => !rule.rooms.includes(k));
  const picked =
    others.length <= FEW_ROOMS && !rule.names.length
      ? others.length
        ? t("allBut", { rooms: list(others).join(tc("listSeparator")) })
        : t("allRooms")
      : [...list(rule.rooms), ...rule.names].join(tc("listSeparator")) || t("allRooms");
  const option = (label: string, checked: boolean, set: (on: boolean) => void) => (
    <label key={label} className="flex min-h-9 items-center gap-2 text-sm text-ink-700 pointer-coarse:min-h-11">
      <Checkbox checked={checked} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );
  return (
    <>
      <details>
        <summary
          data-plain
          aria-label={`${t("inRooms")} — ${l.description}: ${picked}`}
          aria-describedby={nowhere.length ? `nowhere-${l.id}` : undefined}
          className="flex min-h-10 cursor-pointer items-center rounded-control text-sm text-ink-900 underline decoration-ink-300 decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-gold-500 pointer-coarse:min-h-11"
        >
          {picked}
        </summary>
        <div role="group" aria-label={t("roomsOf", { name: l.description })} className="space-y-1 py-1">
          {ROOM_KINDS.map((k) =>
            option(t(`kinds.${k}`), rule.rooms.includes(k), (on) =>
              onChange(l.id, { rooms: on ? [...rule.rooms, k] : rule.rooms.filter((x) => x !== k) }),
            ),
          )}
          {rooms.length || nowhere.length ? (
            <p className="border-t border-ink-200 pt-2 text-xs text-ink-500">{t("byName")}</p>
          ) : null}
          {[...rooms, ...nowhere].map((name) =>
            option(name, asked.has(roomKey(name)), (on) =>
              onChange(l.id, {
                names: on ? [...rule.names, name] : rule.names.filter((x) => roomKey(x) !== roomKey(name)),
              }),
            ),
          )}
        </div>
      </details>
      {nowhere.length ? (
        <div id={`nowhere-${l.id}`}>
          <StatusChip tone="warning" wrap>
            {t("noSuchRoom", { n: nowhere.length, names: nowhere.join(tc("listSeparator")) })}
          </StatusChip>
        </div>
      ) : null}
    </>
  );
}
