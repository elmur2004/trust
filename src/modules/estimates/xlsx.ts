/**
 * A version of an estimate as an Excel workbook the office can keep working in: the lines with live formulas (change a
 * quantity and every total follows), the take-off, what changed since the previous version, and what the client bought.
 * The client layout is built without the cost split, contractors, bases or margin: they are not hidden, they are not there.
 */
import "server-only";
import ExcelJS from "exceljs";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { D } from "@/lib/money";
import ar from "@/i18n/messages/ar.json";
import { buildEstimatePdfData } from "./pdf-data";
import { getPurchases } from "./purchases/repo";
import { getComparison, getTakeoff } from "./work-repo";
import {
  grandTotal,
  head,
  keep,
  line,
  num,
  PAINT,
  paginate,
  put,
  section,
  sheetOf,
  subtotal,
  title,
  type Cell,
} from "./xlsx-book";
import { roomsPage, sheetsPage, sourceOf } from "./xlsx-takeoff";

export const LAYOUTS = ["client", "internal"] as const;
export type Layout = (typeof LAYOUTS)[number];

const T = ar.estimates;

export async function estimateWorkbook(ctx: Ctx, versionId: string, layout: Layout) {
  assertCan(ctx, "estimate.view");
  const internal = layout === "internal";
  if (internal) assertCan(ctx, "estimate.viewInternalCosts");
  const v = await db.estimateVersion.findUnique({
    where: { id: versionId },
    select: {
      versionNo: true,
      estimateId: true,
      superviseClientMaterials: true,
      clientMaterialsTotal: true,
      taxPct: true,
      sections: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          lines: {
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
            select: { id: true, basis: true, clientMaterialsCost: true },
          },
        },
      },
    },
  });
  if (!v) throw NotFound("نسخة المقايسة");
  const d = await buildEstimatePdfData(db, versionId, internal ? "internal-costing" : "client-detailed");
  const withMaterials = v.clientMaterialsTotal.gt(0);
  const withNotes = d.sections.some((s) => s.lines.some((l) => l.note));
  const wb = new ExcelJS.Workbook();
  wb.creator = "TRUST";

  // ── the estimate ──
  const X = T.xlsx;
  const takeoff = await getTakeoff(ctx, versionId);
  const rules = new Map(takeoff.sections.flatMap((x) => x.lines.map((l) => [l.id, l])));
  const columns = [
    { title: "م", width: 6 },
    // the client's copy has room for the whole wording
    { title: T.grid.item, width: internal ? 58 : 88 - (withMaterials ? 17 : 0) - (withNotes ? 20 : 0) },
    { title: T.grid.unit, width: 10 },
    { title: T.grid.qty, width: 11 },
    { title: T.grid.unitPrice, width: 13 },
    { title: X.lineTotal, width: 17 },
    ...(withMaterials ? [{ title: X.clientMaterials, width: 17 }] : []),
    ...(withNotes ? [{ title: X.notes, width: 30 }] : []),
    ...(internal
      ? [
          { title: T.grid.materials, width: 13 },
          { title: T.grid.labor, width: 13 },
          { title: T.grid.contractor, width: 20 },
          { title: X.basis, width: 36 },
          { title: X.qtyFrom, width: 36 },
        ]
      : []),
  ];
  const ws = sheetOf(
    wb,
    X.sheets.estimate,
    columns.map((c) => c.width),
  );
  const e = d.estimate;
  const facts = [
    e.client?.name,
    e.number,
    X.version.replace("{n}", String(e.versionNo)),
    e.date,
    e.region,
    e.areaM2 && `${e.areaM2} م²`,
    e.validUntil && T.editor.validUntil.replace("{date}", e.validUntil),
  ].filter((x): x is string => !!x);
  // the measuring stands after this page and is written before it: the office's lines take their sheets' own totals
  if (takeoff.rooms.length) roomsPage(wb, takeoff, e.title, facts);
  const sheetTotals =
    internal && takeoff.sheets.length ? sheetsPage(wb, takeoff, e.title, facts) : new Map<string, string>();
  title(wb, ws, e.title, facts);
  head(
    ws,
    columns.map((c) => c.title),
  );
  const quantity = (id: string, qty: string): Cell => {
    const rule = rules.get(id);
    const at = rule?.sheet && !rule.manual ? sheetTotals.get(rule.sheet) : undefined;
    return at
      ? { formula: `ROUND(MAX(0,${at}*${rule!.factor}+${rule!.extra}),3)`.replace("+-", "-"), result: Number(qty) }
      : num(qty);
  };
  const subtotals: number[] = [];
  d.sections.forEach((s, i) => {
    section(ws, [i + 1, s.titleAr], ["int"]);
    const first = ws.rowCount + 1;
    s.lines.forEach((l, k) => {
      const extra = v.sections[i]!.lines[k]!;
      const r = ws.rowCount + 1;
      line(
        ws,
        [
          l.n,
          l.description,
          l.unit,
          quantity(extra.id, l.qty),
          num(l.unitPrice),
          { formula: `ROUND(D${r}*E${r},2)`, result: Number(l.lineTotal) },
          ...(withMaterials
            ? [extra.clientMaterialsCost.isZero() ? null : num(extra.clientMaterialsCost.toFixed(2))]
            : []),
          ...(withNotes ? [l.note ?? null] : []),
          ...(internal
            ? [
                num(l.internal!.materialUnitCost),
                num(l.internal!.laborUnitCost),
                l.internal!.contractor,
                [extra.basis, l.internal!.overrideReason].filter(Boolean).join(" · ") || null,
                sourceOf(rules.get(extra.id), takeoff),
              ]
            : []),
        ],
        [
          "int",
          null,
          null,
          "qty",
          "price",
          "money",
          ...(withMaterials ? (["money"] as const) : []),
          ...(withNotes ? [null] : []),
          "price",
          "price",
        ],
      );
    });
    const last = ws.rowCount;
    const sum = (col: string, result: number) =>
      last >= first ? { formula: `SUM(${col}${first}:${col}${last})`, result } : 0;
    const boughtHere = v.sections[i]!.lines.reduce((a, l) => a.plus(l.clientMaterialsCost), D("0"));
    subtotal(
      ws,
      [
        null,
        `${X.sectionTotal} ${s.titleAr}`,
        null,
        null,
        null,
        sum("F", Number(s.subtotal)),
        ...(withMaterials ? [sum("G", Number(boughtHere.toFixed(2)))] : []),
      ],
      [null, null, null, null, null, "money", "money"],
    );
    subtotals.push(ws.rowCount);
  });
  put(ws, []);
  const MONEY = [null, null, null, null, null, "money", "money"] as const;
  const total = (label: string, f: Cell, g: Cell = null, strong = false) =>
    (strong ? grandTotal : line)(ws, [null, label, null, null, null, f, g], [...MONEY]).number;
  const refs = (col: string) => subtotals.map((r) => `${col}${r}`).join("+") || "0";
  const t = d.totals;
  const works = total(
    T.totals.direct,
    { formula: refs("F"), result: Number(t.directCost) },
    withMaterials ? { formula: refs("G"), result: Number(v.clientMaterialsTotal.toFixed(2)) } : null,
  );
  const pct = line(
    ws,
    [null, `${T.totals.supervision} %`, null, null, null, num(t.supervisionPct)],
    [null, null, null, null, null, "qty"],
  ).number;
  const base = v.superviseClientMaterials && withMaterials ? `(F${works}+G${works})` : `F${works}`;
  const supervision = total(
    v.superviseClientMaterials && withMaterials ? X.supervisionOnAll : T.totals.supervisionAmount,
    { formula: `ROUND(${base}*F${pct}/100,2)`, result: Number(t.supervisionAmount) },
  );
  const discount = D(t.discount).isZero() ? null : total(T.totals.discount, num(t.discount));
  const beforeTax = `F${works}+F${supervision}${discount ? `-F${discount}` : ""}`;
  const tax = v.taxPct.isZero()
    ? null
    : total(`${X.tax} ${v.taxPct.toString()}%`, {
        formula: `ROUND((${beforeTax})*${v.taxPct.toString()}/100,2)`,
        result: Number(t.taxAmount),
      });
  const grand = total(
    T.totals.grandTotal,
    { formula: `${beforeTax}${tax ? `+F${tax}` : ""}`, result: Number(t.grandTotal) },
    null,
    true,
  );
  if (withMaterials)
    total(
      T.totals.finishingCost,
      { formula: `F${grand}+G${works}`, result: Number(t.clientMaterials?.finishingCost ?? t.grandTotal) },
      null,
      true,
    );
  if (d.paymentTerms.length) {
    put(ws, []);
    section(ws, [null, T.totals.terms]);
    const firstTerm = ws.rowCount + 1;
    d.paymentTerms.forEach((x, i) => {
      const n = ws.rowCount + 1;
      // the last payment is what is left, so they always add up to the estimate
      const formula =
        i && i === d.paymentTerms.length - 1
          ? `F${grand}-SUM(F${firstTerm}:F${n - 1})`
          : `ROUND(F${grand}*E${n}/100,2)`;
      line(
        ws,
        [i + 1, x.label, null, "%", num(x.percent), { formula, result: Number(x.amount) }],
        ["int", null, null, null, "qty", "money"],
      );
    });
  }
  for (const [label, text] of [
    [X.notes, d.notes],
    [T.details.terms, d.termsText],
  ] as const) {
    if (!text) continue;
    put(ws, []);
    section(ws, [null, label]);
    const rows = text.split(/\n+/).filter((x) => x.trim());
    for (const [i, row] of rows.entries()) {
      const at = put(ws, [null, row.trim()], [], { color: PAINT.soft, runs: true });
      ws.mergeCells(at.number, 2, at.number, 6);
      at.getCell(2).alignment = { ...at.getCell(2).alignment, wrapText: true };
      at.height = 6 + 15 * Math.ceil(row.length / 110);
      if (i < rows.length - 1 && rows.length <= 10) keep(ws, at.number);
    }
  }

  // ── what changed since the version before ──
  if (v.versionNo > 1) {
    const C = T.compare;
    const c = await getComparison(ctx, { estimateId: v.estimateId, from: v.versionNo - 1, to: v.versionNo });
    const changed = c.rows.filter((r) => r.change !== "same");
    const w = sheetOf(wb, X.sheets.compare, [44, 14, 11, 12, 15, 11, 12, 15, 15, 40]);
    title(wb, w, X.sheets.compare, facts);
    head(w, [
      T.grid.item,
      C.change,
      C.qtyBefore,
      C.priceBefore,
      C.totalBefore,
      C.qtyAfter,
      C.priceAfter,
      C.totalAfter,
      C.saving,
      ...(internal ? [X.basis] : []),
    ]);
    const f = [null, null, "qty", "price", "money", "qty", "price", "money", "money"] as const;
    for (const r of changed) {
      const n = w.rowCount + 1;
      line(
        w,
        [
          r.description,
          C.changes[r.change],
          num(r.before.qty),
          num(r.before.unitPrice),
          num(r.before.total),
          num(r.after.qty),
          num(r.after.unitPrice),
          num(r.after.total),
          { formula: `E${n}-H${n}`, result: Number(r.saving) },
          ...(internal ? [r.basis] : []),
        ],
        [...f],
      );
    }
    const s = c.savings;
    for (const [label, value] of [
      [C.works, s.works],
      [C.supervision, s.supervision],
      ...(D(s.discount).isZero() ? [] : [[C.discount, s.discount] as const]),
      ...(D(s.tax).isZero() ? [] : [[C.tax, s.tax] as const]),
      [C.total, s.total],
    ] as const)
      subtotal(w, [label, null, null, null, null, null, null, null, num(value)], [...f]);
  }

  // ── what the client bought: the office's register as it stands now, never in the client's copy ──
  const p = internal ? await getPurchases(ctx, { estimateId: v.estimateId, versionId }) : null;
  if (p?.papers.length) {
    const P = T.purchases;
    const w = sheetOf(wb, X.sheets.purchases, [13, 26, 14, 14, 16, 16, 16, 16, 16, 40]);
    title(wb, w, X.sheets.purchases, facts);
    head(w, [P.date, P.supplier, P.number, P.kind, P.state, P.printed, P.net, P.paid, P.open, P.note]);
    const f = [null, null, null, null, null, "money", "money", "money", "money"] as const;
    for (const x of p.papers)
      line(
        w,
        [
          x.date,
          x.supplierName,
          x.number,
          P.kinds[x.kind],
          P.states[x.state],
          num(x.linesTotal),
          num(x.netTotal),
          num(x.paid),
          num(x.open),
          x.note,
        ],
        [...f],
      );
    subtotal(
      w,
      [null, P.totalNet, null, null, null, null, num(p.totals.net), num(p.totals.paid), num(p.totals.open)],
      [...f],
    );
  }
  wb.eachSheet(paginate);
  return {
    buf: Buffer.from(await wb.xlsx.writeBuffer()),
    filename: `${d.estimate.number ?? "estimate"}-v${d.estimate.versionNo}${internal ? "-internal" : ""}.xlsx`,
  };
}
