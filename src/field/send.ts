/**
 * A field write that answers at once when there is signal and waits in the outbox when there is none. The steps (a
 * photo and a signature, then the movement that refers to them) are stored first, so nothing is lost if the app is
 * closed half way, then sent in order. The answer is about these steps only, found by their own clientMutationId:
 * how many other items left the queue says nothing about them. A refused write is taken out of the queue again,
 * because the screen still holds everything the person typed and shot: what they correct and send replaces it.
 * Browser-only.
 */
import type { ApiResult } from "./device";
import { fieldDb, type OutboxItem } from "./outbox/db";
import { answerOf, enqueue, expectAnswer, flush } from "./outbox/outbox";

export interface Step {
  url: string;
  body: Record<string, unknown>;
  label: string;
  file?: OutboxItem["file"];
  method?: OutboxItem["method"];
}

export type Written<T> =
  | { state: "sent"; data: T }
  | { state: "queued" }
  | { state: "refused"; code: string; message: string; details?: unknown };

export async function sendWrite<T>(steps: Step[]): Promise<Written<T>> {
  const ready = steps.map((s) => {
    const id = (s.body.clientMutationId as string | undefined) ?? crypto.randomUUID();
    return { ...s, id, body: { ...s.body, clientMutationId: id }, hold: true };
  });
  const ids = ready.map((s) => s.id);
  const last = ids.at(-1)!;
  try {
    // a new try of the same photo replaces the row the last one left
    for (const s of ready) await enqueue(s);
  } catch {
    await fieldDb()
      .outbox.bulkDelete(ids)
      .catch(() => undefined);
    return { state: "refused", code: "INTERNAL", message: "" }; // the phone could not keep it (storage full)
  }
  expectAnswer(last);
  await flush(true);
  const answer = answerOf(last) as { data?: T } | null | undefined;
  const left = await Promise.all(ids.map((id) => fieldDb().outbox.get(id)));
  const bad = left.find((r) => r?.status === "failed");
  if (bad) {
    await fieldDb().outbox.bulkDelete(ids);
    const e = bad.error;
    return { state: "refused", code: e?.code ?? "INTERNAL", message: e?.messageAr ?? "", details: e?.details };
  }
  if (left.at(-1)) return { state: "queued" };
  return { state: "sent", data: answer?.data as T };
}

export type Sent<T> = { queued: true } | { queued: false; result: ApiResult<T> };

/** `sendWrite` in the shape of an API answer, for the screens that read it that way. */
export async function sendOrQueue<T>(steps: Step[]): Promise<Sent<T>> {
  const r = await sendWrite<T>(steps);
  if (r.state === "queued") return { queued: true };
  if (r.state === "sent") return { queued: false, result: { ok: true, data: r.data } };
  return { queued: false, result: { ok: false, code: r.code, messageAr: r.message, details: r.details } };
}
