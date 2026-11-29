/** Route helpers for the attendance field API: multipart parsing and the attempt → HTTP mapping. */
import "server-only";
import { Validation } from "@/lib/errors";
import { MAX_UPLOAD_BYTES } from "@/modules/media/process";
import { attemptInput } from "./schema";
import type { AttemptResult, Photo } from "./service";

const MESSAGES: Record<string, (r: AttemptResult) => string> = {
  OUTSIDE_FENCE: (r) => `أنت بره نطاق الموقع بـ ${r.shortfallM ?? "?"} متر`,
  POOR_ACCURACY: () => "الإشارة ضعيفة، اطلع مكان مفتوح وجرب تاني",
  STALE_POSITION: () => "مكانك مش متحدّث؛ جرب تاني",
  NONCE_INVALID: () => "الطلب ده اتستخدم قبل كده؛ ابدأ من الأول",
  NONCE_EXPIRED: () => "الوقت خلص؛ ابدأ من الأول",
  ALREADY_CHECKED_IN: () => "أنت عامل تشيك إن بالفعل",
  ALREADY_CHECKED_OUT: () => "اتعمل تشيك أوت قبل كده",
  NO_OPEN_SESSION: () => "مفيش تشيك إن مفتوح",
  PING_CLOSED: () => "طلب تأكيد المكان اتقفل",
  REPORT_REQUIRED: () => "اكتب تقرير النهارده الأول وبعدين اعمل تشيك أوت",
};

const STATUS: Record<string, number> = {
  NONCE_INVALID: 409,
  NONCE_EXPIRED: 410,
  ALREADY_CHECKED_IN: 409,
  ALREADY_CHECKED_OUT: 409,
  NO_OPEN_SESSION: 409,
  PING_CLOSED: 409,
  REPORT_REQUIRED: 409,
};

export function attemptResponse(r: AttemptResult) {
  if (r.outcome === "REJECTED") {
    const code = r.code ?? "REJECTED";
    return Response.json(
      {
        ok: false,
        code,
        messageAr: MESSAGES[code]?.(r) ?? "المحاولة اترفضت",
        details: { reasons: r.reasons, shortfallM: r.shortfallM },
      },
      { status: STATUS[code] ?? 422 },
    );
  }
  return Response.json({ ok: true, data: r }, { status: r.replay ? 200 : 201 });
}

async function filePart(form: FormData, name: string): Promise<Photo | null> {
  const f = form.get(name);
  if (!(f instanceof File) || f.size === 0) return null;
  return { data: Buffer.from(await f.arrayBuffer()), mime: f.type };
}

/** multipart: `payload` (JSON) + `selfie` / `site` camera images. */
export async function readAttempt(req: Request) {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > 2 * MAX_UPLOAD_BYTES + 256 * 1024) throw Validation("حجم الصور كبير", [{ message: "FILE_TOO_LARGE" }]);
  const form = await req.formData();
  const payload = form.get("payload");
  if (typeof payload !== "string") throw Validation("بيانات ناقصة", [{ message: "VALIDATION" }]);
  const input = attemptInput.parse(JSON.parse(payload));
  return { input, selfie: await filePart(form, "selfie"), site: await filePart(form, "site") };
}

export const requestMeta = (req: Request, receivedAt: Date) => ({
  receivedAt,
  ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? null,
  userAgent: req.headers.get("user-agent"),
});
