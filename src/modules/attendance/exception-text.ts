/** What an exception without its own wording says on its card (pure: the component formats the instants). */
export interface PingFacts {
  sentAt: string | null;
  respondedAt: string | null;
  attempts: number;
}

export interface DetailMessage {
  key:
    | "exceptions.lateBy"
    | "exceptions.earlyBy"
    | "exceptions.attempts"
    | "exceptions.pingMissed"
    | "exceptions.pingMissedNoTime"
    | "exceptions.pingFailed"
    | "exceptions.pingLate";
  values: Record<string, number>;
  times: Record<string, string>;
}

export function detailMessage(
  kind: string,
  detail: Record<string, unknown> | null,
  ping: PingFacts | null,
): DetailMessage | null {
  const msg = (key: DetailMessage["key"], values = {}, times = {}): DetailMessage => ({ key, values, times });
  if (kind === "PING_MISSED" || kind === "PING_LATE") {
    if (!ping?.sentAt) return msg("exceptions.pingMissedNoTime");
    if (kind === "PING_LATE" && ping.respondedAt)
      return msg("exceptions.pingLate", {}, { sent: ping.sentAt, answered: ping.respondedAt });
    return ping.attempts > 0
      ? msg("exceptions.pingFailed", { n: ping.attempts }, { sent: ping.sentAt })
      : msg("exceptions.pingMissed", {}, { sent: ping.sentAt });
  }
  const d = detail ?? {};
  if (typeof d.lateMinutes === "number") return msg("exceptions.lateBy", { m: d.lateMinutes });
  if (typeof d.earlyLeaveMinutes === "number") return msg("exceptions.earlyBy", { m: d.earlyLeaveMinutes });
  if (typeof d.attempts === "number" && d.attempts > 0) return msg("exceptions.attempts", { n: d.attempts });
  return null;
}
