/**
 * The client mutation id of what is in the composer. The same content keeps its id (a retry is never sent twice); any
 * change of words, files or mentions gets a new one, and names the earlier ids so the server can leave out whatever
 * already arrived when only the answer was lost. Pure.
 */
export interface Attempt {
  id: string;
  sig: string;
}

export function nextAttempt(
  tried: Attempt[],
  content: { body: string | null; attachmentIds: string[]; mentionUserIds: string[] },
  newId: () => string,
) {
  const sig = JSON.stringify([content.body, [...content.attachmentIds].sort(), [...content.mentionUserIds].sort()]);
  const same = tried.find((a) => a.sig === sig);
  const id = same?.id ?? newId();
  return {
    tried: same ? tried : [...tried, { id, sig }].slice(-10),
    clientMutationId: id,
    retryOf: tried.filter((a) => a.id !== id).map((a) => a.id),
  };
}
