/** Sign in through Better Auth's real HTTP handler and return the session cookie for later requests. */
import { auth } from "@/lib/auth/auth";

export const BASE = "http://localhost:3000";

export async function signIn(
  identifier: string,
  password: string,
): Promise<{ status: number; cookie: string | null; body: unknown }> {
  const res = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/username`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ username: identifier, password }),
    }),
  );
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const cookie = setCookie
    .map((c) => c.split(";")[0]!)
    .filter((c) => c.startsWith("trust.session_token="))
    .join("; ");
  return { status: res.status, cookie: cookie || null, body: await res.json().catch(() => null) };
}
