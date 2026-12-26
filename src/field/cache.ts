"use client";
/**
 * Reads that must still work without signal (today, the tasks, the report, the custody, a site's store, the suppliers
 * and contractors, the visits): shown from IndexedDB at once, refreshed from the server when it answers, and kept with
 * the time they were fetched.
 */
import { useCallback, useEffect, useState } from "react";
import { api, type ApiResult } from "./device";
import { fieldDb } from "./outbox/db";

export interface CachedRead<T> {
  data: T | null;
  /** Set when what is shown came from the phone because the server gave no good answer. */
  savedAt: number | null;
  /** The data is the phone's copy, also in the moment before the server answers. */
  kept: boolean;
  error: Extract<ApiResult<T>, { ok: false }> | null;
}

/** The only answers that mean "this person may no longer see it": everything else leaves the copy alone. */
const GONE = new Set(["FORBIDDEN", "NOT_FOUND"]);

/** One read: the kept copy first, then what the server says. `show` is called each time there is more to show. */
export async function readKept<T>(key: string, url: string, show: (state: CachedRead<T>) => void) {
  const store = () => fieldDb().cache;
  const kept = () =>
    store()
      .get(key)
      .catch(() => undefined);
  let answered = false;
  void kept().then((row) => {
    // no "saved copy" notice yet: the server may answer in a moment
    if (!answered && row) show({ data: row.value as T, savedAt: null, kept: true, error: null });
  });
  const r = await api<T>(url);
  answered = true;
  if (r.ok) {
    show({ data: r.data, savedAt: null, kept: false, error: null });
    await store()
      .put({ key, value: r.data, savedAt: Date.now() })
      .catch(() => undefined);
    return;
  }
  if (GONE.has(r.code)) {
    await store()
      .delete(key)
      .catch(() => undefined);
    return show({ data: null, savedAt: null, kept: false, error: r });
  }
  const row = await kept();
  show({
    data: (row?.value as T | undefined) ?? null,
    savedAt: row?.savedAt ?? null,
    kept: !!row,
    // without signal the copy speaks for itself
    error: r.code === "OFFLINE" && row ? null : r,
  });
}

/** `version` asks again (after a write); `retry` too, and so does the signal coming back. */
export function useCachedRead<T>(key: string | null, url: string, version = 0): CachedRead<T> & { retry: () => void } {
  const [state, setState] = useState<CachedRead<T> & { key: string | null }>({
    key: null,
    data: null,
    savedAt: null,
    kept: false,
    error: null,
  });
  const [again, setAgain] = useState(0);
  const retry = useCallback(() => setAgain((n) => n + 1), []);
  useEffect(() => {
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [retry]);
  useEffect(() => {
    if (!key) return;
    let live = true;
    void readKept<T>(key, url, (next) => {
      if (live) setState({ key, ...next });
    });
    return () => {
      live = false;
    };
  }, [key, url, version, again]);
  return state.key === key ? { ...state, retry } : { data: null, savedAt: null, kept: false, error: null, retry };
}
