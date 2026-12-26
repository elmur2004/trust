import { requireFieldCtx } from "@/lib/auth/field";
import { route } from "@/lib/http/route";
import { deviceInput } from "@/modules/attendance/schema";
import { registerDevice } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/devices — server-issued device id (kept in IndexedDB + a cookie by the PWA). */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const i = deviceInput.parse(await req.json().catch(() => ({})));
  const r = await registerDevice(ctx, {
    label: i.label,
    known: i.known,
    userAgent: req.headers.get("user-agent"),
  });
  const res = Response.json({ ok: true, data: r }, { status: 201 });
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  res.headers.append(
    "set-cookie",
    `trust_device=${r.deviceId}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`,
  );
  return res;
});
