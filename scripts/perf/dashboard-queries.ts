/**
 * Phase 9 DoD: dashboard queries p95 < 300 ms on the 30-project seed (scripts/perf/seed-scale.ts).
 *   DATABASE_URL=…/trust_perf npx tsx --conditions=react-server scripts/perf/dashboard-queries.ts [runs=60]
 * Runs every dashboard read warm, prints p50 / p95 / max, exits 1 when a p95 reaches 300 ms.
 */
import "dotenv/config";
import { db } from "../../src/lib/db";
import type { Ctx } from "../../src/lib/auth/permissions";
import { approvalCounts, accountantBoard, managerBoard, ownerBoard } from "../../src/modules/dashboards/repo";
import { listAudit } from "../../src/modules/audit/repo";
import { globalSearch } from "../../src/modules/search/repo";
import { myNotifications } from "../../src/modules/notifications/inbox";

const RUNS = Number(process.argv[2] ?? 60);
const LIMIT_MS = 300;

async function bench(name: string, fn: () => Promise<unknown>) {
  for (let k = 0; k < 3; k++) await fn(); // warm
  const ms: number[] = [];
  for (let k = 0; k < RUNS; k++) {
    const t = performance.now();
    await fn();
    ms.push(performance.now() - t);
  }
  ms.sort((a, b) => a - b);
  const q = (p: number) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))]!;
  return { name, p50: Math.round(q(0.5)), p95: Math.round(q(0.95)), max: Math.round(ms.at(-1)!) };
}

async function main() {
  const user = (u: string) => db.user.findUniqueOrThrow({ where: { username: u }, select: { id: true } });
  const owner: Ctx = { userId: (await user("amr")).id, role: "OWNER" };
  const manager: Ctx = { userId: (await user("mahmoud")).id, role: "MANAGER" };
  const acc: Ctx = { userId: (await user("ahmed.acc")).id, role: "ACCOUNTANT" };
  const rows = [
    await bench("ownerBoard", () => ownerBoard(owner)),
    await bench("managerBoard", () => managerBoard(manager)),
    await bench("accountantBoard", () => accountantBoard(acc)),
    await bench("approvalCounts", () => approvalCounts(manager)),
    await bench("audit page 1", () => listAudit(owner, {})),
    await bench("audit filtered", () => listAudit(owner, { action: "payroll" })),
    await bench("search", () => globalSearch(owner, "مشروع")),
    await bench("bell", () => myNotifications(acc)),
  ];
  console.table(rows);
  const slow = rows.filter((r) => r.p95 >= LIMIT_MS);
  if (slow.length) {
    console.error(`FAIL: p95 ≥ ${LIMIT_MS} ms: ${slow.map((r) => r.name).join(", ")}`);
    process.exitCode = 1;
  } else console.log(`OK: every p95 < ${LIMIT_MS} ms (${RUNS} runs each)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
