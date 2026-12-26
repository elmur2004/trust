/**
 * The picked rows that are on screen now. A filter can hide what was picked earlier: a bulk action acts on (and
 * counts) only what the person can see.
 */
export const onScreen = (picked: string[], shown: string[]) => {
  const visible = new Set(shown);
  return picked.filter((id) => visible.has(id));
};
