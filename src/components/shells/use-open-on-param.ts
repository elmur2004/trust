"use client";
/**
 * Lets "New …" shortcuts (top bar and Ctrl+K) open a page's own form: `?new=1` opens it, then the parameter leaves
 * the address so a refresh or "back" does not open it again. Works when you are already on that page.
 */
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

export function useOpenOnParam(name: string, open: () => void) {
  const params = useSearchParams();
  const wanted = params?.has(name) ?? false;
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (!wanted) return;
    // next tick: the form's own state is settled, and React does not warn about a cascading render
    const id = window.setTimeout(() => {
      openRef.current();
      const url = new URL(window.location.href);
      url.searchParams.delete(name);
      window.history.replaceState(null, "", url);
    }, 0);
    return () => window.clearTimeout(id);
  }, [wanted, name]);
}
