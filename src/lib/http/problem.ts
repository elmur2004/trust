/** Maps any thrown error to an HTTP status + the stable error body used by actions and the field API. */
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";

export interface ProblemBody {
  ok: false;
  code: string;
  messageAr: string;
  details?: unknown;
}

export interface Problem {
  status: number;
  body: ProblemBody;
}

const prismaCode = (e: unknown): string | null => {
  if (!(e instanceof Error) || !("code" in e)) return null;
  const code = (e as { code?: unknown }).code;
  return typeof code === "string" && /^P\d{4}$/.test(code) ? code : null;
};

/** For the server's log: a fault of ours, or a figure past its column, which may be a sum we made. */
export const isLogged = (p: Problem) => p.status >= 500 || p.body.code === "NUMBER_TOO_LARGE";

export function toProblem(e: unknown): Problem {
  if (e instanceof DomainError) {
    return { status: e.status, body: { ok: false, code: e.code, messageAr: e.messageAr, details: e.details } };
  }
  if (e instanceof ZodError) {
    const details = e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return { status: 422, body: { ok: false, code: "VALIDATION", messageAr: "في بيانات مش صحيحة", details } };
  }
  // DB immutability triggers (prisma/sql/constraints.sql) raise "immutable: …" (SQLSTATE P0001).
  if (e instanceof Error && /immutable:/.test(e.message)) {
    return { status: 423, body: { ok: false, code: "LOCKED", messageAr: "السجل ده مقفول ومينفعش يتعدّل" } };
  }
  switch (prismaCode(e)) {
    case "P2002":
      return { status: 409, body: { ok: false, code: "DUPLICATE", messageAr: "القيمة دي مستخدمة قبل كده" } };
    case "P2003":
      // a foreign key points at nothing (crafted or stale id): the request is wrong, not the server
      return { status: 422, body: { ok: false, code: "INVALID_REFERENCE", messageAr: "في بيانات مرتبطة مش موجودة" } };
    case "P2020":
      // a figure past what its column holds, or a sum of them (22003): the keyboard slipped
      return { status: 422, body: { ok: false, code: "NUMBER_TOO_LARGE", messageAr: "في رقم أكبر من المسموح" } };
    case "P2025":
      return { status: 404, body: { ok: false, code: "NOT_FOUND", messageAr: "السجل مش موجود" } };
    case "P2034":
      return { status: 409, body: { ok: false, code: "RETRY", messageAr: "حصل تعارض، حاول تاني" } };
  }
  return { status: 500, body: { ok: false, code: "INTERNAL", messageAr: "حصل خطأ غير متوقع، حاول تاني" } };
}
