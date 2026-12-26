/**
 * A select filled from an "active only" list while editing: whoever (or whatever) is chosen now stays an option, so
 * saving without touching the field changes nothing.
 */
export function keepCurrent<T extends { id: string }>(options: T[], current: T | null) {
  return current && !options.some((o) => o.id === current.id) ? [{ ...current, gone: true }, ...options] : options;
}
