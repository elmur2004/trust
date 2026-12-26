/**
 * The day's photos as the phone knows them: what the server has, what is still in the outbox and what was just shot,
 * and the "for the client" mark of each. Pure: the field screen feeds it.
 */
export const UPLOAD_URL = "/api/v1/field/media";
export const SUGGEST_URL = "/api/v1/field/media/suggest";

export interface DayPhoto {
  id: string;
  clientMutationId: string | null;
  visibility: "INTERNAL" | "PENDING_CLIENT" | "CLIENT_APPROVED" | "HIDDEN";
}

/** The fields of an outbox item this needs. */
export interface QueuedWrite {
  id: string;
  url: string;
  status: "pending" | "failed";
  body: Record<string, unknown>;
}

export interface DayEntry {
  /** The upload's id when there is one: the same before and after the photo reaches the server. */
  key: string;
  server?: DayPhoto;
  waiting: boolean;
  refused: boolean;
}

/** One entry per photo, newest first: just shot, then queued, then the server's. */
export function dayEntries(
  projectId: string,
  photos: DayPhoto[],
  justShot: string[],
  queue: QueuedWrite[],
): DayEntry[] {
  const uploads = queue.filter(
    (i) => i.url === UPLOAD_URL && i.body.kind === "PHOTO" && i.body.projectId === projectId,
  );
  const byKey = new Map(photos.map((p) => [p.clientMutationId ?? p.id, p]));
  const local = [...[...justShot].reverse(), ...uploads.map((u) => u.id).reverse()].filter((k) => !byKey.has(k));
  const ordered = [...new Set([...local, ...byKey.keys()])];
  return ordered.map((key) => {
    const server = byKey.get(key);
    const queued = uploads.find((u) => u.id === key);
    return {
      key,
      server,
      waiting: !server && queued?.status === "pending",
      refused: !server && queued?.status === "failed",
    };
  });
}

/** Marked for the client? The phone's latest mark, unless the server refused it; else what the server holds. */
export function isSuggested(e: DayEntry, queue: QueuedWrite[], marks: Record<string, boolean>): boolean {
  const last = queue
    .filter(
      (i) =>
        i.url === SUGGEST_URL && (i.body.photoMutationId === e.key || (e.server && i.body.mediaId === e.server.id)),
    )
    .at(-1);
  if (last?.status !== "failed") {
    const mark = marks[e.key] ?? (last?.body.suggested as boolean | undefined);
    if (mark !== undefined) return mark;
  }
  return e.server?.visibility === "PENDING_CLIENT";
}
