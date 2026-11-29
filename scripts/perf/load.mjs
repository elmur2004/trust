#!/usr/bin/env node
/**
 * Phase 9 load check (no extra dependency): signs in a few demo users, then keeps `CONCURRENCY` virtual users
 * requesting the busiest screens and APIs for `DURATION` seconds and prints latency percentiles and errors.
 *   BASE_URL=http://localhost:3000 CONCURRENCY=20 DURATION=60 node scripts/perf/load.mjs
 * Run it from a second machine against staging before go-live (docs/runbook.md "Load check"); locally it only
 * proves the script and the server's error-free behaviour, not production capacity.
 * Sign-in is rate limited (AUTH_SIGNIN_MAX, and 10/min in nginx): the script signs each user in once.
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 20);
const DURATION_S = Number(process.env.DURATION ?? 60);
const PASSWORD = process.env.SEED_PASSWORD ?? "Trust@2026";

const USERS = {
  owner: {
    username: "amr",
    paths: ["/dashboard", "/api/notifications", "/api/search?q=%D9%81%D9%8A%D9%84%D8%A7", "/projects"],
  },
  manager: { username: "mahmoud", paths: ["/dashboard", "/approvals", "/attendance", "/api/notifications"] },
  accountant: { username: "ahmed.acc", paths: ["/dashboard", "/finance", "/payroll", "/api/notifications"] },
  engineer: { username: "youssef", paths: ["/field", "/field/tasks", "/api/notifications"] },
  client: { username: "karim.villa", paths: ["/portal"] },
};

async function signIn(username) {
  const res = await fetch(`${BASE}/api/auth/sign-in/username`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ username, password: PASSWORD }),
    redirect: "manual",
  });
  if (!res.ok) throw new Error(`sign-in ${username}: HTTP ${res.status} ${await res.text()}`);
  const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  return cookies.join("; ");
}

function pct(sorted, p) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
}

async function main() {
  const sessions = [];
  for (const [role, u] of Object.entries(USERS))
    sessions.push({ role, cookie: await signIn(u.username), paths: u.paths });
  console.log(
    `signed in: ${sessions.map((s) => s.role).join(", ")}; ${CONCURRENCY} virtual users for ${DURATION_S}s → ${BASE}`,
  );

  const stats = new Map(); // path → { ms: number[], errors: number, codes: Map }
  const end = Date.now() + DURATION_S * 1000;
  let total = 0;

  async function vu(k) {
    const s = sessions[k % sessions.length];
    let i = k;
    while (Date.now() < end) {
      const path = s.paths[i++ % s.paths.length];
      const key = `${s.role} ${path.split("?")[0]}`;
      const st = stats.get(key) ?? { ms: [], errors: 0, codes: new Map() };
      stats.set(key, st);
      const t = performance.now();
      try {
        const res = await fetch(`${BASE}${path}`, { headers: { cookie: s.cookie }, redirect: "manual" });
        await res.arrayBuffer();
        st.ms.push(performance.now() - t);
        st.codes.set(res.status, (st.codes.get(res.status) ?? 0) + 1);
        if (res.status >= 400 || (res.status >= 300 && res.status < 400)) st.errors++;
      } catch {
        st.errors++;
      }
      total++;
    }
  }

  const started = Date.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, (_, k) => vu(k)));
  const secs = (Date.now() - started) / 1000;

  const rows = [...stats.entries()].map(([key, st]) => {
    const ms = st.ms.sort((a, b) => a - b);
    return {
      route: key,
      n: ms.length,
      p50: Math.round(pct(ms, 0.5)),
      p95: Math.round(pct(ms, 0.95)),
      p99: Math.round(pct(ms, 0.99)),
      errors: st.errors,
      codes: [...st.codes.entries()].map(([c, n]) => `${c}×${n}`).join(" "),
    };
  });
  console.table(rows);
  const errors = rows.reduce((a, r) => a + r.errors, 0);
  console.log(`${total} requests in ${secs.toFixed(1)}s (${(total / secs).toFixed(1)} req/s), errors: ${errors}`);
  if (errors > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
