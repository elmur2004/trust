/**
 * Fields of the editor save when they are left. A button that freezes the version first saves whatever a field still
 * shows unsaved (a save that was refused, or one not sent yet), so the frozen version is what is on the screen.
 */
import type { ActionResult } from "@/lib/actions/define-action";

/** What a field shows but has not saved: the save to make, why it cannot be saved, or nothing. */
export type UnsavedEdit = { save: (revision: number) => Promise<ActionResult<unknown>> } | { invalid: string } | null;
/** One reader per field, registered by the field itself. */
export type Unsaved = Map<string, () => UnsavedEdit>;

const revisionOf = (data: unknown) => {
  const d = data as { version?: { editRevision?: number }; editor?: { version?: { editRevision?: number } } } | null;
  return d?.editor?.version?.editRevision ?? d?.version?.editRevision;
};

/** The first refusal is returned and nothing is frozen. */
export async function saveThenFreeze<R>(
  unsaved: Unsaved,
  revision: number,
  freeze: () => Promise<ActionResult<R>>,
): Promise<ActionResult<R>> {
  let current = revision;
  for (const read of [...unsaved.values()]) {
    const edit = read();
    if (!edit) continue;
    if ("invalid" in edit) return { ok: false, code: edit.invalid, messageAr: "" };
    const r = await edit.save(current);
    if (!r.ok) return r;
    current = revisionOf(r.data) ?? current;
  }
  return freeze();
}
