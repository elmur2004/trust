/**
 * A pure reading of a text (or of a text and what it stands under), worked out once for each: screens ask about the
 * same few hundred names at every key somebody types. What it gives is shared: never change it.
 */
export function remembered<A extends string[], T extends NonNullable<unknown>>(
  read: (...texts: A) => T,
  atMost = 4000,
): (...texts: A) => T {
  const known = new Map<string, T>();
  return (...given) => {
    // `names.map(roomKey)` hands over the place in the list too
    const texts = given.slice(0, read.length) as A;
    const key = texts.join("\n");
    const before = known.get(key);
    if (before !== undefined) return before;
    // a server that has read thousands of files starts over
    if (known.size >= atMost) known.clear();
    const now = read(...texts);
    known.set(key, now);
    return now;
  };
}
