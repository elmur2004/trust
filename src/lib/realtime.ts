/**
 * One Postgres LISTEN connection per server process (never one per browser): DB triggers NOTIFY 'chat_message'
 * and 'portal_lock' with ids only; SSE routes subscribe here and fan out after their own access checks.
 */
import "server-only";
import pg from "pg";

type Handler = (payload: Record<string, string>) => void;
const CHANNELS = ["chat_message", "portal_lock"] as const;
export type Channel = (typeof CHANNELS)[number];

const g = globalThis as unknown as {
  __trustRealtime?: { client: pg.Client | null; ready: Promise<void> | null; subs: Map<Channel, Set<Handler>> };
};
const state = (g.__trustRealtime ??= { client: null, ready: null, subs: new Map() });

async function connect() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  client.on("notification", (n) => {
    const set = state.subs.get(n.channel as Channel);
    if (!set?.size || !n.payload) return;
    let payload: Record<string, string>;
    try {
      payload = JSON.parse(n.payload) as Record<string, string>;
    } catch {
      return;
    }
    for (const h of set) h(payload);
  });
  client.on("error", () => {
    // the next subscriber reconnects; open streams fall back to polling on the client
    state.client = null;
    state.ready = null;
  });
  await client.connect();
  for (const c of CHANNELS) await client.query(`LISTEN ${c}`);
  state.client = client;
}

/** Subscribe to a channel; returns the unsubscribe function. */
export async function subscribe(channel: Channel, handler: Handler): Promise<() => void> {
  if (!state.ready)
    state.ready = connect().catch((e: unknown) => {
      state.ready = null;
      throw e;
    });
  await state.ready;
  const set = state.subs.get(channel) ?? new Set<Handler>();
  set.add(handler);
  state.subs.set(channel, set);
  return () => set.delete(handler);
}
