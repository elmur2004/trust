/** Request headers seen by the mocked `next/headers` in integration tests (see setup.int.ts). */
export const testHeaders: { current: Headers } = { current: new Headers() };

export function asRequest(cookie: string | null, extra: Record<string, string> = {}) {
  testHeaders.current = new Headers({ ...(cookie ? { cookie } : {}), ...extra });
}
