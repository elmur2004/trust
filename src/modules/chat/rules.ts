/** Which buttons a message shows. The server enforces the same rules; this only hides what would be refused. */
interface Msg {
  mine: boolean;
  card: unknown;
  deleted: boolean;
  createdAt: string;
}

/** The author edits their own text for `windowMs` after sending. */
export const canEdit = (m: Msg, now: number, windowMs: number) =>
  m.mine && !m.card && !m.deleted && now - Date.parse(m.createdAt) <= windowMs;

/** A moderator deletes any message that is not a system card, at any time. */
export const canDelete = (m: Msg, now: number, windowMs: number, moderator: boolean) =>
  !m.card && !m.deleted && (moderator || canEdit(m, now, windowMs));
