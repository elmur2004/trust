/**
 * Deep scan for internal fields in anything a client can receive (docs/modules/01-auth-roles.md Acceptance:
 * "A client cannot see internal chat, internal photos, costs or margins in any API response").
 */
export const FORBIDDEN_PORTAL_KEY =
  /(cost|labou?r|contractor|margin|profit|markup|overhead|supervision|internal|overrideReason|unitPrice|wage|salary|payroll|custody|discountReason|editRevision|contentHash|createdById|sentById|decidedById|storageKey|billTo|clientId|supplier|vendor|purchase|audit|fence|accuracy|lat$|lng$|radius|polygon|takeoff|basis$|rooms$|clientMaterials|upstand|qtyManual|notes?$)/i;

/** `allow`: keys a specific DTO may legitimately carry (e.g. a quotation's `unitPrice` in phase 3). */
export function findForbiddenKeys(value: unknown, path = "$", allow: readonly string[] = []): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => findForbiddenKeys(v, `${path}[${i}]`, allow));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
      ...(FORBIDDEN_PORTAL_KEY.test(k) && !allow.includes(k) ? [`${path}.${k}`] : []),
      ...findForbiddenKeys(v, `${path}.${k}`, allow),
    ]);
  }
  return [];
}

export function expectPortalSafe(value: unknown, opts: { allow?: readonly string[] } = {}): void {
  const hits = findForbiddenKeys(value, "$", opts.allow);
  if (hits.length) throw new Error(`Portal payload leaks internal fields: ${hits.join(", ")}`);
}
