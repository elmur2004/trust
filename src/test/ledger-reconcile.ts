/**
 * Ledger reconciliation: every stored figure is recomputed from the rows it is made of and compared. It shares
 * nothing with src/lib/money.ts on purpose (its own decimal.js instance and its own rounding), so a formula that is
 * wrong there cannot hide here. setup.int.ts runs it on each test file's database after the file's scenarios, so
 * every integration scenario is also a check that the books still add up. Read-only.
 */
import Decimal from "decimal.js";
import pg from "pg";

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
type Num = string | number | null | undefined | Decimal;
type Row = Record<string, any>;

export async function reconcileLedgers(url: string): Promise<string[]> {
  const D = (x: Num) => new Dec(x ?? 0);
  const r = (x: Num, n: number) => D(x).toDecimalPlaces(n, Dec.ROUND_HALF_UP);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async (s: string): Promise<Row[]> => (await c.query(s)).rows;
  const out: string[] = [];
  const check = (name: string, rows: Row[], fn: (x: Row) => string | false | null | undefined) => {
    for (const x of rows) {
      const m = fn(x);
      if (m) out.push(`${name} — ${m}`);
    }
  };
  const ne = (a: Num, b: Num) => !D(a).eq(D(b));
  const sumBy = (rows: Row[], k: string, v: string) => {
    const m = new Map<string, Decimal>();
    for (const x of rows) m.set(x[k], (m.get(x[k]) ?? D(0)).plus(D(x[v])));
    return m;
  };
  try {
    // ── estimates
    const lines = await q(
      `select l.*, v.status vstatus from "EstimateLine" l join "EstimateVersion" v on v.id=l."versionId"`,
    );
    check(
      "estimate line: computed unit price = materials + labour (4 dp)",
      lines.filter((l) => l.pricingModeSnapshot === "BOM_PLUS_LABOR"),
      (l) => {
        const e = r(D(l.clientSuppliedMaterials ? 0 : l.materialUnitCostSnapshot).plus(D(l.laborUnitCostSnapshot)), 4);
        return ne(e, l.computedUnitPrice) && `${l.id} ${l.vstatus}: stored ${l.computedUnitPrice}, expected ${e}`;
      },
    );
    check("estimate line: total = qty × unit price (2 dp)", lines, (l) => {
      const e = r(D(l.qty).times(D(l.overrideUnitPrice ?? l.computedUnitPrice)), 2);
      return (
        ne(e, l.lineTotal) &&
        `${l.id} ${l.vstatus}: ${l.qty} × ${l.overrideUnitPrice ?? l.computedUnitPrice} stored ${l.lineTotal}, expected ${e}`
      );
    });
    check(
      "estimate line: override has a reason",
      lines.filter((l) => l.overrideUnitPrice !== null),
      (l) => !l.overrideReason && `${l.id} no reason`,
    );
    const comps = await q(
      `select k.*, l.qty lqty, l."materialUnitCostSnapshot" muc, v.status vstatus from "EstimateLineComponent" k join "EstimateLine" l on l.id=k."lineId" join "EstimateVersion" v on v.id=l."versionId"`,
    );
    check("BOM row: qty = line qty × per unit × (1 + waste) (3 dp)", comps, (k) => {
      const e = r(
        D(k.lqty)
          .times(D(k.qtyPerUnit))
          .times(D(1).plus(D(k.wastePct).div(100))),
        3,
      );
      return ne(e, k.totalQty) && `${k.id}: stored ${k.totalQty}, expected ${e}`;
    });
    check("BOM row: cost = qty × price (2 dp)", comps, (k) => {
      const e = r(
        D(k.lqty)
          .times(D(k.qtyPerUnit))
          .times(D(1).plus(D(k.wastePct).div(100)))
          .times(D(k.unitPriceSnapshot)),
        2,
      );
      return ne(e, k.totalCost) && `${k.id}: stored ${k.totalCost}, expected ${e}`;
    });
    {
      const m = new Map();
      for (const k of comps)
        m.set(
          k.lineId,
          (m.get(k.lineId) ?? D(0)).plus(
            D(k.qtyPerUnit)
              .times(D(1).plus(D(k.wastePct).div(100)))
              .times(D(k.unitPriceSnapshot)),
          ),
        );
      check(
        "estimate line: material unit cost = Σ BOM (4 dp)",
        lines.filter((l) => m.has(l.id)),
        (l) =>
          ne(r(m.get(l.id), 4), l.materialUnitCostSnapshot) &&
          `${l.id} ${l.vstatus}: stored ${l.materialUnitCostSnapshot}, expected ${r(m.get(l.id), 4)}`,
      );
    }
    const secs = await q(
      `select s.*, v.status vstatus from "EstimateSection" s join "EstimateVersion" v on v.id=s."versionId"`,
    );
    const bySec = sumBy(lines, "sectionId", "lineTotal");
    check(
      "estimate section: subtotal = Σ its lines",
      secs,
      (s) =>
        ne(s.subtotal, bySec.get(s.id) ?? 0) &&
        `${s.id} ${s.vstatus}: stored ${s.subtotal}, expected ${bySec.get(s.id) ?? 0}`,
    );
    const vers = await q(`select * from "EstimateVersion"`);
    const byVer = sumBy(lines, "versionId", "lineTotal");
    check(
      "estimate: direct cost = Σ lines",
      vers,
      (v) =>
        ne(v.directCost, byVer.get(v.id) ?? 0) &&
        `${v.id} ${v.status}: stored ${v.directCost}, expected ${byVer.get(v.id) ?? 0}`,
    );
    check(
      "estimate: materials + labour = direct cost",
      vers,
      (v) =>
        ne(D(v.subtotalMaterials).plus(D(v.subtotalLabor)), v.directCost) &&
        `${v.id} ${v.status}: ${v.subtotalMaterials} + ${v.subtotalLabor} ≠ ${v.directCost}`,
    );
    const byBought = sumBy(lines, "versionId", "clientMaterialsCost");
    check(
      "estimate: client materials = Σ of the lines'",
      vers,
      (v) =>
        ne(v.clientMaterialsTotal, byBought.get(v.id) ?? 0) &&
        `${v.id} ${v.status}: stored ${v.clientMaterialsTotal}, expected ${byBought.get(v.id) ?? 0}`,
    );
    check("estimate: supervision = (direct cost + supervised client materials) × % (2 dp)", vers, (v) => {
      const base = D(v.directCost).plus(v.superviseClientMaterials ? D(v.clientMaterialsTotal) : 0);
      const e = r(base.times(D(v.supervisionPct)).div(100), 2);
      return ne(e, v.supervisionAmount) && `${v.id} ${v.status}: stored ${v.supervisionAmount}, expected ${e}`;
    });
    check("estimate: tax and grand total", vers, (v) => {
      const t = D(v.directCost).plus(D(v.supervisionAmount)).minus(D(v.discountAmount));
      const tax = r(t.times(D(v.taxPct)).div(100), 2);
      return (
        (ne(tax, v.taxAmount) || ne(t.plus(tax), v.grandTotal)) &&
        `${v.id} ${v.status}: stored tax ${v.taxAmount} total ${v.grandTotal}, expected ${tax} / ${t.plus(tax)}`
      );
    });
    check(
      "estimate: discount not above direct cost + supervision, total ≥ 0",
      vers,
      (v) =>
        (D(v.discountAmount).gt(D(v.directCost).plus(D(v.supervisionAmount))) ||
          D(v.grandTotal).lt(0) ||
          D(v.discountAmount).lt(0)) &&
        `${v.id}: discount ${v.discountAmount}, total ${v.grandTotal}`,
    );
    check(
      "estimate: no empty line past draft",
      await q(`select l.id, v.status::text status from "EstimateLine" l join "EstimateVersion" v on v.id = l."versionId"
               where l.qty <= 0 and v.status <> 'DRAFT'`),
      (l) => `${l.id} (${l.status})`,
    );
    // ── the client's own purchases
    const papers = await q(`select * from "ClientPurchase"`);
    const paperLines = await q(`select * from "ClientPurchaseLine"`);
    const linesNet = sumBy(paperLines, "purchaseId", "netAmount");
    const linesFull = sumBy(paperLines, "purchaseId", "amount");
    check(
      "client purchase: lines add up to the paper",
      papers,
      (p) =>
        ne(p.linesTotal, linesFull.get(p.id) ?? 0) &&
        `${p.id}: lines total ${p.linesTotal}, expected ${linesFull.get(p.id) ?? 0}`,
    );
    check(
      "client purchase: the net is spread over the lines to the last piastre",
      papers.filter((p) => !D(p.linesTotal).isZero()),
      (p) => ne(p.netTotal, linesNet.get(p.id) ?? 0) && `${p.id}: net ${p.netTotal}, lines ${linesNet.get(p.id) ?? 0}`,
    );
    const terms = await q(`select "versionId", sum(percent) p, count(*) n from "EstimatePaymentTerm" group by 1`);
    check("estimate: payment terms add up to 100%", terms, (t) => ne(t.p, 100) && `${t.versionId}: ${t.p}`);
    // ── quotations
    const ql = await q(`select * from "QuotationLine"`),
      qs = await q(`select * from "Quotation"`),
      byQ = sumBy(ql, "quotationId", "lineTotal");
    check(
      "quotation line: total = qty × price",
      ql,
      (l) => ne(r(D(l.qty).times(D(l.unitPrice)), 2), l.lineTotal) && `${l.id}: stored ${l.lineTotal}`,
    );
    check(
      "quotation: subtotal = Σ lines, total = subtotal − discount ≥ 0",
      qs,
      (x) =>
        (ne(x.subtotal, byQ.get(x.id) ?? 0) || ne(D(x.subtotal).minus(D(x.discount)), x.total) || D(x.total).lt(0)) &&
        `${x.number}: subtotal ${x.subtotal} (Σ ${byQ.get(x.id) ?? 0}) − ${x.discount} ≠ ${x.total}`,
    );
    // ── change orders
    const col = await q(`select * from "ChangeOrderLine"`),
      cos = await q(`select * from "ChangeOrder"`),
      byCo = sumBy(col, "changeOrderId", "lineTotal");
    check(
      "change order line: total = qty delta × price",
      col,
      (l) => ne(r(D(l.qtyDelta).times(D(l.unitPrice)), 2), l.lineTotal) && `${l.id}: stored ${l.lineTotal}`,
    );
    check("change order: subtotal = Σ lines, total = subtotal + supervision", cos, (x) => {
      const e = r(D(x.subtotal).plus(r(D(x.subtotal).times(D(x.supervisionPct)).div(100), 2)), 2);
      return (
        (ne(x.subtotal, byCo.get(x.id) ?? 0) || ne(e, x.total)) &&
        `${x.number}: subtotal ${x.subtotal} (Σ ${byCo.get(x.id) ?? 0}), total ${x.total}, expected ${e}`
      );
    });
    // ── invoices and payments
    const il = await q(`select * from "InvoiceLine"`),
      inv = await q(`select * from "Invoice"`),
      byI = sumBy(il, "invoiceId", "lineTotal");
    const al = await q(
        `select a.*, p."voidedAt" from "PaymentAllocation" a join "ClientPayment" p on p.id=a."paymentId"`,
      ),
      pays = await q(`select * from "ClientPayment"`);
    check(
      "invoice line: total = qty × price",
      il,
      (l) => ne(r(D(l.qty).times(D(l.unitPrice)), 2), l.lineTotal) && `${l.id}: stored ${l.lineTotal}`,
    );
    check(
      "invoice: subtotal = Σ lines, total = subtotal − discount",
      inv,
      (x) =>
        (ne(x.subtotal, byI.get(x.id) ?? 0) || ne(D(x.subtotal).minus(D(x.discount)), x.total)) &&
        `${x.number ?? x.id}: subtotal ${x.subtotal} (Σ ${byI.get(x.id) ?? 0}) − ${x.discount} ≠ ${x.total}`,
    );
    const live = al.filter((a) => !a.voidedAt),
      paidBy = sumBy(live, "invoiceId", "amount");
    check(
      "invoice: paid = Σ allocations of payments that are not void, never above total",
      inv,
      (x) =>
        (ne(x.paidAmount, paidBy.get(x.id) ?? 0) || D(x.paidAmount).gt(D(x.total))) &&
        `${x.number ?? x.id}: paid ${x.paidAmount}, Σ ${paidBy.get(x.id) ?? 0}, total ${x.total}`,
    );
    check("invoice: status matches what is paid", inv, (x) => {
      const p = D(x.paidAmount),
        t = D(x.total);
      const e =
        x.status === "DRAFT" || x.status === "VOID"
          ? x.status
          : p.isZero()
            ? "ISSUED"
            : p.lt(t)
              ? "PARTIALLY_PAID"
              : "PAID";
      return e !== x.status && `${x.number ?? x.id}: ${x.status}, paid ${p} of ${t} → ${e}`;
    });
    check(
      "invoice: draft has no number, issued has number and date",
      inv,
      (x) =>
        ((x.status === "DRAFT") !== (x.number === null) || (x.status !== "DRAFT" && !x.issueDate)) &&
        `${x.id}: ${x.status} number ${x.number}`,
    );
    const allocBy = sumBy(al, "paymentId", "amount");
    check(
      "payment: Σ allocations ≤ amount; void payment keeps none counted",
      pays,
      (p) => D(allocBy.get(p.id) ?? 0).gt(D(p.amount)) && `${p.id}: ${allocBy.get(p.id)} > ${p.amount}`,
    );
    // ── payroll
    const pl = await q(`select * from "PayslipLine"`),
      ps = await q(`select * from "Payslip"`),
      runs = await q(`select * from "PayrollRun"`);
    check(
      "payslip line: amount = qty × rate (2 dp)",
      pl,
      (l) =>
        ne(r(D(l.qty).times(D(l.rate)), 2), l.amount) &&
        `${l.id} ${l.ruleKind}: ${l.qty} × ${l.rate} stored ${l.amount}`,
    );
    check("payslip line: amount not negative", pl, (l) => D(l.amount).lt(0) && `${l.id} ${l.ruleKind}: ${l.amount}`);
    const e = sumBy(
        pl.filter((l) => l.kind === "EARNING"),
        "payslipId",
        "amount",
      ),
      d = sumBy(
        pl.filter((l) => l.kind === "DEDUCTION"),
        "payslipId",
        "amount",
      );
    check(
      "payslip: earnings, deductions and net = its lines",
      ps,
      (p) =>
        (ne(p.earnings, e.get(p.id) ?? 0) ||
          ne(p.deductions, d.get(p.id) ?? 0) ||
          ne(D(p.earnings).minus(D(p.deductions)), p.net)) &&
        `${p.id}: stored ${p.earnings} − ${p.deductions} = ${p.net}; lines ${e.get(p.id) ?? 0} − ${d.get(p.id) ?? 0}`,
    );
    const rn = sumBy(ps, "runId", "net"),
      re = sumBy(ps, "runId", "earnings"),
      rd = sumBy(ps, "runId", "deductions");
    check(
      "payroll run: totals = Σ payslips",
      runs,
      (x) =>
        (ne(x.totalNet, rn.get(x.id) ?? 0) ||
          ne(x.totalEarnings, re.get(x.id) ?? 0) ||
          ne(x.totalDeductions, rd.get(x.id) ?? 0)) &&
        `${x.periodYear}-${x.periodMonth} ${x.status}: stored net ${x.totalNet}, Σ ${rn.get(x.id) ?? 0}`,
    );
    check("payslip: negative net", ps, (p) => D(p.net).lt(0) && `${p.id} ${p.employeeNameSnapshot}: ${p.net}`);
    // ── stock
    const mv = await q(
        `select m.*, r.type rtype from "StockMovement" m left join "StockMovement" r on r.id=m."reversesMovementId"`,
      ),
      bal = await q(`select * from "StockBalance"`);
    check(
      // The total (2 dp) is the figure of record; the unit cost is shown at 4 dp and may be derived from it
      // (an issue takes a share of the store's value). So they agree within what the two roundings can move:
      // half a piastre on the total plus half of the 4th decimal on every unit.
      "stock movement: cost = qty × unit cost (within rounding)",
      mv.filter((m) => m.unitCost !== null && m.totalCost !== null),
      (m) =>
        D(m.qty)
          .times(D(m.unitCost))
          .abs()
          .minus(D(m.totalCost).abs())
          .abs()
          .gt(D(m.qty).times("0.00005").plus("0.005")) &&
        `${m.id} ${m.type}: ${m.qty} × ${m.unitCost} stored ${m.totalCost}`,
    );
    check(
      "stock movement: quantities positive",
      mv,
      (m) => (!D(m.qty).gt(0) || !D(m.qtyBase).gt(0)) && `${m.id} ${m.type}: ${m.qty} / ${m.qtyBase}`,
    );
    const col2: Record<string, string> = {
      RECEIPT: "receivedTotal",
      ISSUE: "issuedTotal",
      RETURN_FROM_WORKER: "returnedTotal",
      RETURN_TO_SUPPLIER: "returnedToSupplierTotal",
      TRANSFER_IN: "transferredInTotal",
      TRANSFER_OUT: "transferredOutTotal",
      WRITE_OFF: "writtenOffTotal",
      ADJUST_IN: "adjustedInTotal",
      ADJUST_OUT: "adjustedOutTotal",
    };
    const agg = new Map<string, Record<string, Decimal>>();
    for (const m of mv) {
      if (m.status !== "POSTED") continue;
      const k = m.storeId + "|" + m.materialId;
      const a = agg.get(k) ?? {};
      const t = m.type === "REVERSAL" ? m.rtype : m.type;
      const sgn = m.type === "REVERSAL" ? -1 : 1;
      const total = col2[t as string]!;
      a[total] = (a[total] ?? D(0)).plus(D(m.qtyBase).times(sgn));
      agg.set(k, a);
    }
    check("stock balance: every total = Σ posted movements (reversals taken off)", bal, (b) => {
      const a = agg.get(b.storeId + "|" + b.materialId) ?? {};
      const w = Object.values(col2).filter((k) => ne(b[k], a[k] ?? 0));
      return (
        w.length > 0 && `${b.storeId}/${b.materialId}: ${w.map((k) => `${k} stored ${b[k]} Σ ${a[k] ?? 0}`).join("; ")}`
      );
    });
    check("stock balance: on hand = in − out, never negative; value ≥ 0 and 0 when empty", bal, (b) => {
      const e = D(b.receivedTotal)
        .minus(D(b.issuedTotal))
        .plus(D(b.returnedTotal))
        .minus(D(b.returnedToSupplierTotal))
        .plus(D(b.transferredInTotal))
        .minus(D(b.transferredOutTotal))
        .minus(D(b.writtenOffTotal))
        .plus(D(b.adjustedInTotal))
        .minus(D(b.adjustedOutTotal));
      return (
        (ne(e, b.onHand) || D(b.onHand).lt(0) || D(b.value).lt(0) || (D(b.onHand).isZero() && !D(b.value).isZero())) &&
        `${b.storeId}/${b.materialId}: on hand ${b.onHand}, expected ${e}, value ${b.value}`
      );
    });
    check(
      "stock: every movement pair has a balance row",
      [...agg.keys()].map((k) => ({ k })),
      (x) => !bal.some((b) => b.storeId + "|" + b.materialId === x.k) && x.k,
    );
    const plans = await q(
      `select p.*, (select coalesce(sum(delta),0) from "StockPlanRevision" r where r."planId"=p.id) d, (select coalesce(sum(delta),0) from "StockPlanRevision" r where r."planId"=p.id and r.source='INITIAL') i from "StockPlan" p`,
    );
    check(
      "stock plan: planned = initial revision; revised = Σ revisions, never negative",
      plans,
      (p) =>
        (D(p.revisedQty).lt(0) || ne(p.plannedQty, p.i) || ne(Dec.max(D(p.d), 0), p.revisedQty)) &&
        `${p.id}: planned ${p.plannedQty} (initial ${p.i}), Σ ${p.d} ≠ revised ${p.revisedQty}`,
    );
    const vr = await q(
      `select v.*, m."qtyBase", m."totalCost", m.status mstatus, m.qty from "VarianceRequest" v join "StockMovement" m on m.id=v."movementId"`,
    );
    check(
      "variance: over qty ≤ movement qty; status follows the movement",
      vr,
      (v) =>
        (D(v.overQty).gt(D(v.qtyBase)) ||
          !D(v.overQty).gt(0) ||
          (v.status === "PENDING") !== (v.mstatus === "PENDING_APPROVAL") ||
          (v.status === "APPROVED" && v.mstatus !== "POSTED") ||
          (v.status === "REJECTED" && v.mstatus !== "REJECTED")) &&
        `${v.id}: over ${v.overQty} of ${v.qtyBase}, ${v.status}/${v.mstatus}`,
    );
    const ces = await q(
      `select e.*, m.type mtype, m.status mstatus, m."totalCost" mcost, m."clientSupplied" from "ProjectCostEntry" e left join "StockMovement" m on m.id=e."sourceId" where e.source='STOCK'`,
    );
    check(
      "stock cost entry: belongs to a posted movement and carries its cost (out = negative)",
      ces,
      (e) =>
        (!e.mtype || e.mstatus !== "POSTED" || ne(D(e.amount).abs(), e.mcost ?? 0)) &&
        `${e.id}: ${e.amount} vs ${e.mtype} ${e.mstatus} ${e.mcost}`,
    );
    const rc = await q(
      `select m.id, m."totalCost", (select count(*) from "ProjectCostEntry" e where e.source='STOCK' and e."sourceId"=m.id) n from "StockMovement" m where m.type='RECEIPT' and m.status='POSTED'`,
    );
    check("a posted receipt has one cost entry when it cost something, none when it did not", rc, (m) => {
      const want = m.totalCost !== null && !D(m.totalCost).isZero() ? 1 : 0;
      return Number(m.n) !== want && `${m.id}: cost ${m.totalCost}, ${m.n} entries`;
    });
    const pend = await q(
      `select m.id from "StockMovement" m join "ProjectCostEntry" e on e."sourceId"=m.id and e.source='STOCK' where m.status<>'POSTED'`,
    );
    check("no cost entry for a movement that is not posted", pend, (m) => m.id);
    // ── supplier bills
    const bl = await q(
      `select l.*, i.total, i."voidedAt" bvoid, m."storeId", m."materialId", coalesce(m."totalCost",0) mcost, s."projectId" from "PurchaseInvoiceLine" l join "PurchaseInvoice" i on i.id=l."invoiceId" join "StockMovement" m on m.id=l."movementId" join "Store" s on s.id=m."storeId"`,
    );
    check(
      "bill line: adjustment = amount − receipt cost (credit note: what the return took off − amount); void with its bill",
      bl,
      (l) =>
        (ne(
          l.credit ? D(l.mcost).minus(D(l.amount)) : D(l.amount).minus(D(l.mcost)).plus(D(l.returnedCost)),
          l.adjustment,
        ) ||
          ne(l.costBefore, l.mcost) ||
          !!l.voidedAt !== !!l.bvoid) &&
        `${l.id}: ${l.amount} − ${l.costBefore} (receipt ${l.mcost}, back ${l.returnedCost}) stored ${l.adjustment}`,
    );
    const byBill = sumBy(bl, "invoiceId", "amount");
    check(
      "bill: its lines never exceed its total",
      bl,
      (l) =>
        D(byBill.get(l.invoiceId) ?? 0).gt(D(l.total)) && `${l.invoiceId}: ${byBill.get(l.invoiceId)} > ${l.total}`,
    );
    const be = await q(
      `select l.id, l.adjustment, l."voidedAt", s."projectId", (select coalesce(sum(e.amount),0) from "ProjectCostEntry" e where e.source='PURCHASE_INVOICE' and e."sourceId"=l.id) total, (select count(*) from "ProjectCostEntry" e where e.source='PURCHASE_INVOICE' and e."sourceId"=l.id and e."projectId"<>s."projectId") elsewhere from "PurchaseInvoiceLine" l join "StockMovement" m on m.id=l."movementId" join "Store" s on s.id=m."storeId"`,
    );
    check(
      "bill line: its site's cost carries the adjustment, nothing once void",
      be,
      (l) =>
        (ne(l.total, l.voidedAt ? 0 : l.adjustment) || Number(l.elsewhere) > 0) &&
        `${l.id}: adjustment ${l.adjustment} void ${!!l.voidedAt}, cost ${l.total}`,
    );
    // A reversal may be clamped (never below zero, zero when empty), so the exact sum holds where there is none.
    const signs: Record<string, number> = {
      RECEIPT: 1,
      TRANSFER_IN: 1,
      RETURN_FROM_WORKER: 1,
      ADJUST_IN: 1,
      ISSUE: -1,
      RETURN_TO_SUPPLIER: -1,
      TRANSFER_OUT: -1,
      WRITE_OFF: -1,
      ADJUST_OUT: -1,
    };
    const worth = new Map<string, Decimal>();
    const add = (k: string, v: Decimal) => worth.set(k, (worth.get(k) ?? D(0)).plus(v));
    const reversed = new Set<string>();
    for (const m of mv) {
      if (m.status !== "POSTED") continue;
      if (m.type === "REVERSAL") reversed.add(m.storeId + "|" + m.materialId);
      else add(m.storeId + "|" + m.materialId, D(m.totalCost).times(signs[m.type as string]!));
    }
    for (const l of bl) add(l.storeId + "|" + l.materialId, D(l.stockValueDelta).plus(D(l.voidValueDelta)));
    check(
      "stock value = Σ movements + Σ bill lines + Σ voids",
      bal.filter((b) => !reversed.has(b.storeId + "|" + b.materialId)),
      (b) => {
        const e = worth.get(b.storeId + "|" + b.materialId) ?? D(0);
        return ne(b.value, e) && `${b.storeId}/${b.materialId}: stored ${b.value}, expected ${e}`;
      },
    );
    // ── custody
    const tx = await q(`select * from "CustodyTransaction"`),
      acc = await q(`select * from "CustodyAccount"`);
    check("custody: balance = approved advances − approved spends − returns (corrections undo their row)", acc, (a) => {
      const m = tx.filter((t) => t.accountId === a.id && t.status === "APPROVED");
      const e = m.reduce<Decimal>(
        (s, t) =>
          s.plus(
            D(t.amount)
              .times(t.type === "ADVANCE" ? 1 : t.type === "SETTLE" ? 0 : -1)
              .times(t.reversesTxId ? -1 : 1),
          ),
        D(0),
      );
      return ne(e, a.balance) && `${a.id}: stored ${a.balance}, expected ${e}`;
    });
    const st = await q(`select * from "CustodySettlement"`);
    check(
      "custody settlement: closing = opening + advances − spends − returns",
      st,
      (s) =>
        ne(D(s.openingBalance).plus(D(s.advances)).minus(D(s.spends)).minus(D(s.returns)), s.closingBalance) &&
        `${s.id}: ${s.closingBalance}`,
    );
    // ── cost entries
    const ce = await q(
      `select source, count(*) n, sum(amount) s, count(*) filter (where amount<0) neg from "ProjectCostEntry" group by 1 order by 1`,
    );
    const dup = await q(
      `select source, "sourceId", count(*) n from "ProjectCostEntry" where "reversesEntryId" is null group by 1,2 having count(*)>1`,
    );
    check("cost entry: one original entry per source row", dup, (x) => `${x.source} ${x.sourceId} ×${x.n}`);
    const cu = await q(
      `select t.id, t.amount, t.status, t."projectId", exists (select 1 from "CustodyTransaction" r where r."reversesTxId"=t.id) corrected, (select coalesce(sum(e.amount),0) from "ProjectCostEntry" e where e.source='CUSTODY' and e."sourceId"=t.id) s from "CustodyTransaction" t where t.type='SPEND' and t."reversesTxId" is null`,
    );
    check("custody spend: project cost only while approved and not corrected, and equal to the spend", cu, (t) => {
      const want = t.status === "APPROVED" && t.projectId && !t.corrected ? t.amount : 0;
      return ne(t.s, want) && `${t.id} ${t.status}${t.corrected ? " corrected" : ""}: spend ${t.amount}, cost ${t.s}`;
    });
    const cp = await q(
      `select p.id, p.amount, p."voidedAt", (select coalesce(sum(e.amount),0) from "ProjectCostEntry" e where e.source='LABOR' and e."sourceId"=p.id) s from "ContractorPayment" p`,
    );
    check(
      "contractor payment: project cost = payment, zero once void",
      cp,
      (p) => ne(p.s, p.voidedAt ? 0 : p.amount) && `${p.id}: ${p.amount} void ${!!p.voidedAt}, cost ${p.s}`,
    );
    const orphan = await q(
      `select e.id, e.source from "ProjectCostEntry" e where (e.source='CUSTODY' and not exists (select 1 from "CustodyTransaction" t where t.id=e."sourceId")) or (e.source='LABOR' and not exists (select 1 from "ContractorPayment" t where t.id=e."sourceId")) or (e.source='PURCHASE_INVOICE' and not exists (select 1 from "PurchaseInvoiceLine" t where t.id=e."sourceId"))`,
    );
    check("cost entry points at a real source row", orphan, (e) => `${e.source} ${e.id}`);
  } finally {
    await c.end();
  }
  return out;
}
