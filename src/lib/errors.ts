/**
 * Typed domain errors. Services throw these; actions/route handlers map them to UI/HTTP (src/lib/http/problem.ts).
 * The UI shows `errors.<code>` from messages/*.json; `messageAr` is the fallback for logs and unknown codes.
 */
export class DomainError extends Error {
  constructor(
    public code: string,
    public messageAr: string,
    public status: number,
    public details?: unknown,
  ) {
    super(code);
    this.name = "DomainError";
  }
}

export const isDomainError = (e: unknown): e is DomainError => e instanceof DomainError;

export const Unauthorized = () => new DomainError("UNAUTHORIZED", "سجّل الدخول الأول", 401);
export const Forbidden = () => new DomainError("FORBIDDEN", "مالكش صلاحية للإجراء ده", 403);
export const NotFound = (what: string) => new DomainError("NOT_FOUND", `${what} مش موجود`, 404);
export const Conflict = (code: string, messageAr: string, details?: unknown) =>
  new DomainError(code, messageAr, 409, details);
export const Validation = (messageAr: string, details?: unknown) =>
  new DomainError("VALIDATION", messageAr, 422, details);
export const Locked = (messageAr = "السجل ده مقفول ومينفعش يتعدّل", details?: unknown) =>
  new DomainError("LOCKED", messageAr, 423, details);
export const RateLimited = () => new DomainError("RATE_LIMITED", "محاولات كتير، استنى شوية وحاول تاني", 429);
export const PasswordChangeRequired = () =>
  new DomainError("PASSWORD_CHANGE_REQUIRED", "لازم تغيّر كلمة المرور الأول", 403);
