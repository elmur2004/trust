import { describe, expect, it } from "vitest";
import {
  D,
  moneyDiff,
  nextStockValue,
  outflowValue,
  qtyBalance,
  sum,
  weightedUnitCost,
  workerReturnValue,
} from "@/lib/money";
import type { BaseType } from "../ledger";
import { takenBackBy, takenBackByReceipt, valueMove, worthOf, type LedgerRow } from "../valuation";

/**
 * A store that posts the way the service does (outflows at the moving average of the stored value, a worker's return
 * at its share of what is out) and records bills through the replay. The stored value and the site's cost are what the
 * database keeps; the replay must always agree with them.
 */
class Store {
  rows: LedgerRow[] = [];
  value = D("0");
  cost = D("0");
  adjustments = new Map<string, ReturnType<typeof D>>();
  private n = 0;
  private clock = 0;
  day = "2026-12-01";

  private add(type: BaseType, qty: string, cost: ReturnType<typeof D> | null, supplierId: string | null = null) {
    const id = `m${++this.n}`;
    this.rows.push({
      id,
      type,
      qty: D(qty),
      cost,
      supplierId,
      clientSupplied: false,
      day: this.day,
      postedAt: new Date(++this.clock),
      bill: null,
    });
    return id;
  }
  get now() {
    return worthOf(this.rows);
  }
  receive(qty: string, cost: string | null, supplier = "s") {
    const id = this.add("RECEIPT", qty, cost === null ? null : D(cost), supplier);
    this.value = sum([this.value, cost ?? "0"]);
    this.cost = sum([this.cost, cost ?? "0"]);
    return id;
  }
  private out(type: BaseType, qty: string, supplier: string | null = null) {
    const { onHand } = this.now;
    const worth = outflowValue(qty, onHand, this.value);
    const id = this.add(type, qty, worth, supplier);
    this.value = nextStockValue(this.value, moneyDiff("0", worth), this.now.onHand);
    return { id, worth };
  }
  issue = (qty: string) => this.out("ISSUE", qty).id;
  writeOff = (qty: string) => this.out("WRITE_OFF", qty).id;
  backToSupplier(qty: string, supplier = "s") {
    const { id, worth } = this.out("RETURN_TO_SUPPLIER", qty, supplier);
    this.cost = moneyDiff(this.cost, worth);
    return id;
  }
  bringBack(qty: string) {
    const w = this.now;
    const unit = w.onHand.gt(0)
      ? weightedUnitCost(this.value, w.onHand)
      : weightedUnitCost(w.receivedCost, w.receivedQty);
    const worth = workerReturnValue(qty, { qty: w.outQty, value: w.outValue }, unit);
    const id = this.add("RETURN_FROM_WORKER", qty, worth);
    this.value = sum([this.value, worth]);
    return id;
  }
  bill(receipt: string, amount: string, day = this.day) {
    const r = this.rows.find((x) => x.id === receipt)!;
    const back = takenBackBy(takenBackByReceipt(this.rows).get(receipt), day);
    const change = moneyDiff(amount, moneyDiff(r.cost ?? "0", back.cost));
    const before = this.rows.map((x) => ({ ...x }));
    r.bill = { amount: D(amount), returnedQty: back.qty, day, at: new Date(++this.clock) };
    const part = valueMove(before, this.rows);
    this.value = nextStockValue(this.value, part, this.now.onHand);
    this.cost = sum([this.cost, change]);
    this.adjustments.set(receipt, change);
    return part;
  }
  void(receipt: string) {
    const r = this.rows.find((x) => x.id === receipt)!;
    const change = moneyDiff("0", this.adjustments.get(receipt)!);
    const before = this.rows.map((x) => ({ ...x }));
    r.bill = null;
    this.value = nextStockValue(this.value, valueMove(before, this.rows), this.now.onHand);
    this.cost = sum([this.cost, change]);
    this.adjustments.delete(receipt);
  }
  reverse(id: string) {
    const r = this.rows.find((x) => x.id === id)!;
    const before = this.now;
    this.rows = this.rows.filter((x) => x !== r);
    this.value = nextStockValue(this.value, moneyDiff(this.now.value, before.value), this.now.onHand);
    if (r.type === "RECEIPT") this.cost = moneyDiff(this.cost, r.cost ?? "0");
    if (r.type === "RETURN_TO_SUPPLIER") this.cost = sum([this.cost, r.cost ?? "0"]);
  }
}
const s = (x: ReturnType<typeof D>) => x.toFixed(2);

describe("a full bill with a credit note for what went back (owner, 2026-12-27)", () => {
  const rows = (billed: string | null, credited: string | null): LedgerRow[] => {
    const x = new Store();
    const r = x.receive("10", "1000");
    const back = x.backToSupplier("2");
    const line = (amount: string) => ({ amount: D(amount), returnedQty: D("0"), day: x.day, at: new Date(99) });
    return x.rows.map((m) =>
      m.id === r && billed
        ? { ...m, bill: line(billed) }
        : m.id === back && credited
          ? { ...m, bill: line(credited) }
          : m,
    );
  };
  it("the shelf is worth the bill less the credit", () => {
    expect(s(worthOf(rows("1200", null)).value)).toBe("960.00"); // two of ten at the average until the note comes
    expect(s(worthOf(rows("1200", "240")).value)).toBe("960.00");
    expect(s(worthOf(rows("1200", "150")).value)).toBe("1050.00");
    expect(s(worthOf(rows(null, "150")).value)).toBe("850.00");
  });
  it("a credit above what is on the shelf never makes it negative", () => {
    expect(s(worthOf(rows(null, "5000")).value)).toBe("0.00");
  });
});

describe("what a store is worth when a supplier's bill changes a price", () => {
  it("goods taken back before the bill are not taken off twice", () => {
    const x = new Store();
    const r = x.receive("10", "1000");
    x.backToSupplier("2");
    expect([s(x.cost), s(x.value)]).toEqual(["800.00", "800.00"]);
    x.bill(r, "800"); // the paper charges for the 8 that stayed
    expect([s(x.cost), s(x.value)]).toEqual(["800.00", "800.00"]);
    x.void(r);
    x.bill(r, "880");
    expect([s(x.cost), s(x.value)]).toEqual(["880.00", "880.00"]);
  });

  it("goods taken back after the bill's day were on the paper: only the return takes them off", () => {
    const x = new Store();
    const r = x.receive("10", "1000");
    x.day = "2026-12-05";
    x.backToSupplier("2");
    x.bill(r, "1000", "2026-12-03");
    expect([s(x.cost), s(x.value)]).toEqual(["800.00", "800.00"]);
  });

  it("with goods given out before the return, the bill is shared between the shelf and the workers", () => {
    const x = new Store();
    const r = x.receive("10", "1000");
    x.issue("4");
    x.backToSupplier("4");
    x.bill(r, "660"); // 6 stayed: 4 with workers, 2 on the shelf
    expect([s(x.cost), s(x.value), s(x.now.outValue)]).toEqual(["660.00", "220.00", "440.00"]);
    x.bringBack("4");
    expect(s(x.value)).toBe("660.00");
  });

  it("a bill typed wrong, then voided after goods left: nothing of it comes back with them", () => {
    const x = new Store();
    const r = x.receive("10", "1000");
    x.bill(r, "10000");
    x.issue("5");
    x.void(r);
    expect([s(x.cost), s(x.value)]).toEqual(["1000.00", "500.00"]);
    x.bill(r, "1200");
    x.bringBack("5");
    expect([s(x.cost), s(x.value)]).toEqual(["1200.00", "1200.00"]);
  });

  it("the smaller case: bill, issue, void, return", () => {
    const x = new Store();
    const r = x.receive("10", "1000");
    x.bill(r, "1200");
    x.issue("5");
    x.void(r);
    x.bringBack("5");
    expect(s(x.value)).toBe("1000.00");
  });

  it("an issue taken back after the bill brings the billed price to the shelf", () => {
    const x = new Store();
    const r = x.receive("10", null);
    const wrong = x.issue("10");
    x.bill(r, "1000");
    expect([s(x.value), s(x.now.outValue)]).toEqual(["0.00", "1000.00"]);
    x.reverse(wrong);
    expect([s(x.value), s(x.now.outValue)]).toEqual(["1000.00", "0.00"]);
  });

  it("a delivery all used before the next one arrived puts nothing on the shelf", () => {
    const x = new Store();
    const first = x.receive("10", "1000");
    x.issue("10");
    x.receive("10", "1000");
    expect(s(x.bill(first, "1200"))).toBe("0.00");
    expect(s(x.value)).toBe("1000.00");
  });

  it("two deliveries and half of the goods out: both bills together move the shelf once", () => {
    const x = new Store();
    const [a, b] = [x.receive("10", "1000"), x.receive("10", "1000")];
    x.issue("10");
    x.bill(a, "1200");
    x.bill(b, "1200");
    expect([s(x.value), s(x.now.outValue)]).toEqual(["1200.00", "1200.00"]);
  });

  it("a reversed delivery whose goods were partly used leaves the rest at its own price", () => {
    const x = new Store();
    const wrong = x.receive("10", "1000");
    x.receive("10", "2000");
    x.issue("5");
    x.reverse(wrong);
    expect([s(x.value), s(x.now.outValue), s(x.cost)]).toEqual(["1000.00", "1000.00", "2000.00"]);
  });

  it("goods used before the delivery that covers them came: that delivery pays for them", () => {
    const x = new Store();
    x.receive("5", "50");
    const wrong = x.receive("10", "200");
    x.issue("10");
    x.receive("10", "300");
    x.reverse(wrong); // 5 on hand; the workers had 5 of the first and 5 of the last
    expect([s(x.value), s(x.now.outValue), s(x.cost)]).toEqual(["150.00", "200.00", "350.00"]);
  });

  it("goods brought back before their delivery was undone need no cover any more", () => {
    const x = new Store();
    const wrong = x.receive("10", "1000");
    x.issue("8");
    x.bringBack("3");
    x.receive("10", "2000");
    x.reverse(wrong); // 5 on hand and 5 with workers, all of the second delivery
    expect([s(x.value), s(x.now.outValue), s(x.cost)]).toEqual(["1000.00", "1000.00", "2000.00"]);
  });

  it("after a supplier return, the order of two bills does not matter", () => {
    const life = (first: 0 | 1) => {
      const x = new Store();
      const both = [x.receive("10", "1000"), x.receive("10", "1000")];
      x.backToSupplier("5");
      const amounts = ["1500", "750"];
      for (const k of [first, 1 - first]) x.bill(both[k]!, amounts[k]!);
      return [s(x.value), s(x.cost)];
    };
    expect(life(0)).toEqual(["2250.00", "2250.00"]);
    expect(life(1)).toEqual(["2250.00", "2250.00"]);
  });

  it("voiding a bill after a return, then billing the next delivery, leaves what the site paid", () => {
    const x = new Store();
    const a = x.receive("2", "200");
    x.bill(a, "300");
    const b = x.receive("9", "1800");
    x.backToSupplier("5");
    x.void(a);
    x.bill(b, "600");
    expect([s(x.value), s(x.cost)]).toEqual([s(x.now.value), "800.00"]);
    expect(s(x.value)).toBe("800.00");
  });

  it("each return comes out of that supplier's newest delivery before it", () => {
    const x = new Store();
    const a = x.receive("10", "1000", "one");
    const b = x.receive("3", "300", "one");
    x.receive("10", "1000", "two");
    x.backToSupplier("5", "one");
    const c = x.receive("10", "1000", "one");
    const back = takenBackByReceipt(x.rows);
    expect(back.get(b)!.map((p) => p.qty.toString())).toEqual(["3"]);
    expect(back.get(a)!.map((p) => p.qty.toString())).toEqual(["2"]);
    expect(back.has(c)).toBe(false);
    expect(s(sum([...back.values()].flat().map((p) => p.cost)))).toBe("500.00");
  });
});

/** Deterministic pseudo-random numbers, so a failure can be repeated from its seed. */
function dice(seed: number) {
  let a = seed;
  return (n: number) => {
    a = (a * 1103515245 + 12345) % 2147483648;
    return Math.floor((a / 2147483648) * n);
  };
}

describe("random lives of a store", { timeout: 60_000 }, () => {
  const seeds = Array.from({ length: 60 }, (_, i) => i + 1);

  it("the stored value is always the replayed one, and shelf + workers = what the site paid", () => {
    for (const seed of seeds) {
      const roll = dice(seed);
      const x = new Store();
      const receipts: string[] = [];
      const undo: string[] = [];
      const steps: string[] = [];
      for (let i = 0; i < 30; i++) {
        const w = x.now;
        const q = String(roll(40) + 1);
        const pick = receipts[roll(Math.max(receipts.length, 1))];
        const kind = roll(8);
        if (kind <= 1) receipts.push(x.receive(q, roll(3) === 0 ? null : String(roll(5000))));
        else if (kind <= 3 && w.onHand.gte(D(q))) undo.push(x.issue(q));
        else if (kind === 4 && w.outQty.gte(D(q))) undo.push(x.bringBack(q));
        else if (kind === 5 && pick && !x.adjustments.has(pick)) x.bill(pick, String(roll(8000)));
        else if (kind === 6 && pick && x.adjustments.has(pick)) x.void(pick);
        else if (kind === 7 && undo.length) {
          const id = undo[undo.length - 1]!;
          const r = x.rows.find((y) => y.id === id)!;
          // the service refuses to take back more than is on hand, or to leave more returned than issued
          const possible = r.type === "ISSUE" ? qtyBalance([w.outQty], [r.qty]).gte(0) : w.onHand.gte(r.qty);
          if (!possible) continue;
          undo.pop();
          x.reverse(id);
        } else continue;
        steps.push(`${kind}:${q}`);
        const now = x.now;
        const at = `seed ${seed} step ${i} (${steps.join(" ")})`;
        expect(s(now.value), `stored value, ${at}`).toBe(s(x.value));
        const gap = moneyDiff(sum([now.value, now.outValue]), x.cost).abs();
        expect(gap.lte(D("0.01").times(steps.length)), `gap ${gap}, ${at}`).toBe(true);
      }
    }
  });

  it("the order of the bills does not matter, and a voided bill leaves no trace", () => {
    for (const seed of seeds) {
      const life = (bills: "none" | "forward" | "backward" | "voided", returns = true) => {
        const roll = dice(seed);
        const x = new Store();
        const receipts: string[] = [];
        const half = () => {
          for (let i = 0; i < 12; i++) {
            const q = String(roll(30) + 1);
            const cost = String(roll(3000));
            const kind = roll(6);
            const w = x.now;
            if (kind <= 1) receipts.push(x.receive(q, cost));
            else if (kind <= 3 && w.onHand.gte(D(q))) x.issue(q);
            else if (kind === 4 && w.outQty.gte(D(q))) x.bringBack(q);
            else if (kind === 5 && returns && w.onHand.gte(D(q))) x.backToSupplier(q);
          }
        };
        half();
        const billed = receipts.map((id, i) => [id, String(((seed * 37 + i * 101) % 40) * 100)] as const);
        if (bills === "backward") billed.reverse();
        if (bills !== "none") for (const [id, amount] of billed) x.bill(id, amount);
        half();
        if (bills === "voided") for (const [id] of billed) x.void(id);
        return [s(x.value), s(x.now.outValue), s(x.cost)].join(" / ");
      };
      expect(life("backward"), `seed ${seed}`).toBe(life("forward"));
      // a return posted while the bill was live keeps the price it left at, so the site's cost is compared without any
      expect(life("voided", false), `seed ${seed}`).toBe(life("none", false));
      const goods = (x: string) => x.split(" / ").slice(0, 2);
      expect(goods(life("voided")), `seed ${seed}`).toEqual(goods(life("none")));
    }
  });
});
