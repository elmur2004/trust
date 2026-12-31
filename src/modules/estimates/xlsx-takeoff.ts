/** The measuring behind an estimate as pages of its workbook: the rooms, and the measure sheets with live totals. */
import "server-only";
import type ExcelJS from "exceljs";
import { D } from "@/lib/money";
import ar from "@/i18n/messages/ar.json";
import { measureRoom, rowQty, sheetQty, sizesOf, type Measure } from "./takeoff";
import type { TakeoffDto } from "./work-repo";
import { head, line, num, PAINT, section, sheetOf, smallHead, subtotal, title, type Format } from "./xlsx-book";

const K = ar.estimates.takeoff;
const X = ar.estimates.xlsx;
type Room = TakeoffDto["rooms"][number];
type Rule = TakeoffDto["sections"][number]["lines"][number];

const size = (w: string, h: string) => `${D(w).toString()}×${D(h).toString()}`;
/** Every opening of a room in words: "باب 0.95×2.2 · شباك 1.95×2.25 (عدد 2)". */
function openingsOf(r: Room) {
  const usual = [
    { kind: "DOOR" as const, count: r.doorCount, width: r.doorWidth, height: r.doorHeight },
    { kind: "WINDOW" as const, count: r.windowCount, width: r.windowWidth, height: r.windowHeight },
  ].filter((o) => o.count > 0);
  return [...usual, ...r.openings]
    .map((o) => {
      const sized = D(o.width).isZero() ? "" : ` ${size(o.width, o.height)}`;
      return `${K.openingKinds[o.kind]}${sized}${o.count > 1 ? ` (${K.count} ${o.count})` : ""}`;
    })
    .join(" · ");
}

const COLUMNS = ["FLOOR_AREA", "CEILING_AREA", "WALL_AREA", "SKIRTING", "WATERPROOFING"] as const satisfies Measure[];

export function roomsPage(wb: ExcelJS.Workbook, t: TakeoffDto, name: string, facts: string[]) {
  const levels = t.rooms.some((r) => r.level);
  const ws = sheetOf(wb, X.sheets.takeoff, [24, 14, 8, 10, 10, 11, 34, 13, 13, 13, 13, 13]);
  title(wb, ws, name, facts);
  head(ws, [
    K.room,
    K.kind,
    K.count,
    K.length,
    K.width,
    K.height,
    X.openings,
    ...COLUMNS.map((m) => (m === "SKIRTING" ? X.skirting : K.measures[m])),
  ]);
  const formats: Format[] = [null, null, "int", "qty", "qty", "qty", null, ...COLUMNS.map(() => "qty" as const)];
  const first = ws.rowCount + 1;
  let level: string | null | undefined;
  for (const r of t.rooms) {
    if (levels && r.level !== level)
      section(ws, [
        `${r.level ?? K.noLevel}${r.floors > 1 ? ` (${K.floor.times} × ${r.floors}: ${X.forAllFloors})` : ""}`,
      ]);
    level = r.level;
    const m = measureRoom(r, t.waterproofUpstand);
    line(
      ws,
      [
        r.nameAr,
        K.kinds[r.kind],
        r.count * r.floors,
        num(r.length),
        num(r.width),
        num(r.height),
        openingsOf(r),
        ...COLUMNS.map((c) => Number(m[c].toFixed(3))),
      ],
      formats,
    );
  }
  const last = ws.rowCount;
  const total = (c: (typeof COLUMNS)[number]) =>
    Number(t.rooms.reduce((a, r) => a.plus(measureRoom(r, t.waterproofUpstand)[c].toFixed(3)), D("0")).toFixed(3));
  subtotal(
    ws,
    [
      X.sectionTotal,
      null,
      null,
      null,
      null,
      null,
      null,
      ...COLUMNS.map((c, i) => {
        const col = ws.getColumn(8 + i).letter;
        return { formula: `SUM(${col}${first}:${col}${last})`, result: total(c) };
      }),
    ],
    formats,
  );
  if (t.unitArea) line(ws, [K.measures.UNIT_AREA, null, null, num(t.unitArea)], formats);
}

/** The measure sheets one under the other. Gives back where each one's total stands, for the lines that take it. */
export function sheetsPage(wb: ExcelJS.Workbook, t: TakeoffDto, name: string, facts: string[]) {
  const at = new Map<string, string>();
  const unitName = (code: string) => t.units.find((u) => u.code === code)?.nameAr ?? code;
  const ws = sheetOf(wb, X.sheets.sheets, [26, 36, 9, 11, 11, 11, 14]);
  title(wb, ws, name, facts);
  const formats: Format[] = [null, null, "qty", "qty", "qty", "qty", "qty"];
  for (const s of t.sheets) {
    section(ws, [s.nameAr, null, null, null, null, null, unitName(s.unitCode)]);
    smallHead(ws, [X.place, X.what, K.count, K.length, K.width, K.height, X.lineTotal]);
    const sizes = sizesOf(s.unitCode);
    const first = ws.rowCount + 1;
    for (const r of s.rows) {
      const n = ws.rowCount + 1;
      const cols = [
        ...(r.count === null ? [] : ["C"]),
        ...(["length", "width", "height"] as const).flatMap((f, i) =>
          sizes.includes(f) && r[f] !== null ? ["DEF"[i]!] : [],
        ),
      ];
      const qty = rowQty(r, s.unitCode);
      line(
        ws,
        [
          r.place,
          r.label,
          num(r.count),
          num(r.length),
          num(r.width),
          num(r.height),
          cols.length
            ? {
                formula: `${r.deduct ? "-" : ""}${cols.map((c) => `${c}${n}`).join("*")}`,
                result: Number((r.deduct ? qty.neg() : qty).toString()),
              }
            : 0,
        ],
        formats,
        r.deduct ? { color: PAINT.danger } : {},
      );
    }
    const last = ws.rowCount;
    subtotal(
      ws,
      [
        X.sectionTotal,
        null,
        null,
        null,
        null,
        null,
        last >= first
          ? { formula: `ROUND(MAX(0,SUM(G${first}:G${last})),3)`, result: Number(sheetQty(s.rows, s.unitCode)) }
          : 0,
      ],
      formats,
    );
    // an empty sheet measures nothing: its lines keep the quantity they have, as a figure
    if (s.rows.length) at.set(s.id, `'${X.sheets.sheets}'!G${ws.rowCount}`);
    ws.addRow([]);
  }
  return at;
}

/** Where a line's quantity comes from, in words: "مسطح الأرضية: مطبخ، ريسبشن × 1.05 + 2". */
export function sourceOf(rule: Rule | undefined, t: TakeoffDto) {
  if (!rule?.measure) return null;
  const sheet = rule.measure === "SHEET" ? t.sheets.find((s) => s.id === rule.sheet)?.nameAr : undefined;
  const rooms = [...rule.rooms.map((k) => K.kinds[k]), ...rule.names].join("، ");
  const what = sheet
    ? `${K.measures.SHEET}: ${sheet}`
    : `${K.measures[rule.measure]}${rule.measure === "UNIT_AREA" ? "" : `: ${rooms || K.allRooms}`}`;
  const extra = D(rule.extra);
  return [
    what,
    D(rule.factor).eq(1) ? "" : ` × ${D(rule.factor).toString()}`,
    extra.isZero() ? "" : extra.isNegative() ? ` − ${extra.neg().toString()}` : ` + ${extra.toString()}`,
    rule.manual ? ` (${X.typed})` : "",
  ].join("");
}
