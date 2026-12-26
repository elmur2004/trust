/**
 * The live connection follows the tab: open only while the page is visible, so a chat left open in a background tab
 * stops counting as "watching" and its reader gets pushes again. `open(true)` means the person came back. Pure.
 */
export function followVisibility(
  doc: {
    visibilityState: string;
    addEventListener: (type: "visibilitychange", fn: () => void) => void;
    removeEventListener: (type: "visibilitychange", fn: () => void) => void;
  },
  on: { open: (returned: boolean) => void; close: () => void },
) {
  let open = false;
  let opened = false;
  const sync = () => {
    const visible = doc.visibilityState !== "hidden";
    if (visible === open) return;
    open = visible;
    if (!visible) return on.close();
    on.open(opened);
    opened = true;
  };
  // a page opened in the background connects when it is first shown, and loads what it missed then
  if (doc.visibilityState === "hidden") opened = true;
  sync();
  doc.addEventListener("visibilitychange", sync);
  return () => {
    doc.removeEventListener("visibilitychange", sync);
    if (open) on.close();
    open = false;
  };
}
