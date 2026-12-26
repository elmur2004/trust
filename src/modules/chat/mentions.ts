/** "@" mentions in the composer and in message text. Pure and client-safe. */
export interface Named {
  id: string;
  name: string;
}

/**
 * The mention being typed at the caret: "@" at the start or after a space, then up to a full name (names have
 * spaces). The picker shows only while some member's name contains it, so ordinary text after "@" closes it.
 */
export function mentionQuery(text: string, caret: number): { start: number; q: string } | null {
  const m = /(^|\s)@([^@\n]{0,40})$/.exec(text.slice(0, caret));
  if (!m || m[2]!.startsWith(" ")) return null;
  return { start: m.index + m[1]!.length, q: m[2]! };
}

export function applyMention(text: string, caret: number, name: string) {
  const at = mentionQuery(text, caret);
  if (!at) return { text, caret };
  const head = `${text.slice(0, at.start)}@${name} `;
  return { text: head + text.slice(caret), caret: head.length };
}

/** Who to mention: the picked people whose name is still written in the message. */
export const mentionedIds = (body: string, picked: Named[]) => [
  ...new Set(picked.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id)),
];

/** The message cut into plain text and "@name" parts, for highlighting. */
export function splitMentions(body: string, names: string[]) {
  const tokens = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length).map((n) => `@${n}`);
  const out: { text: string; mention: boolean }[] = [];
  let plain = "";
  for (let i = 0; i < body.length;) {
    const hit = body[i] === "@" ? tokens.find((x) => body.startsWith(x, i)) : undefined;
    if (!hit) {
      plain += body[i];
      i += 1;
      continue;
    }
    if (plain) out.push({ text: plain, mention: false });
    plain = "";
    out.push({ text: hit, mention: true });
    i += hit.length;
  }
  if (plain) out.push({ text: plain, mention: false });
  return out;
}
