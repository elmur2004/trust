/**
 * How a copy kept on the phone is shown: a copy from another Cairo day never passes as today's. Pure.
 */
import { cairoHm, todayCairo } from "@/lib/time";
import type { OutboxItem } from "./outbox/db";

/** Morning status is taken until noon (attendance repo `fieldToday`). */
const MORNING_UNTIL = "12:00";

export function todayView<
  T extends {
    today: string;
    sites: { morning: unknown }[];
    open: unknown;
    ping: unknown;
    morning: { from: string; open: boolean };
    reportDue: boolean;
  },
>(data: T, fromPhone: boolean, now = new Date()): { data: T; stale: boolean } {
  const today = todayCairo(now);
  if (!fromPhone) return { data, stale: false };
  const stale = data.today < today;
  const hm = cairoHm(now);
  const morning = { ...data.morning, open: hm >= data.morning.from && hm <= MORNING_UNTIL };
  if (!stale) return { data: { ...data, morning }, stale };
  const sites = data.sites.map((s) => ({ ...s, morning: null }));
  return { data: { ...data, today, sites, morning, open: null, ping: null, reportDue: false }, stale };
}

export function draftView<
  T extends {
    workDate: string;
    tasks: unknown[];
    issued: unknown[];
    requests: unknown[];
    report: unknown;
    hasSession: boolean;
    editable: boolean;
    open: boolean;
  },
>(draft: T, askedFor: string | undefined, fromPhone: boolean, now = new Date()): T {
  if (!fromPhone) return draft;
  const today = todayCairo(now);
  // checking in needs signal, so a copy that says "no session" may be older than the check-in: the server decides
  if (askedFor || draft.workDate >= today) return { ...draft, hasSession: true };
  return {
    ...draft,
    workDate: today,
    tasks: [],
    issued: [],
    requests: [],
    report: null,
    hasSession: true,
    editable: true,
    open: false,
  };
}

/** Tasks with a change still waiting to be sent, and the checklist ticks among those changes (later wins). */
export function queuedTaskChanges(items: OutboxItem[]) {
  const pending: string[] = [];
  const ticks: Record<string, boolean> = {};
  for (const it of items) {
    const id = it.status === "pending" ? /^\/api\/v1\/field\/tasks\/([^/]+)$/.exec(it.url)?.[1] : undefined;
    if (!id) continue;
    if (!pending.includes(id)) pending.push(id);
    if (it.body.op === "check") ticks[`${id}:${it.body.index}`] = !!it.body.done;
  }
  return { pending, ticks };
}
