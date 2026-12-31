/** What a page keeps in its browser tab. A private window or a full store loses the convenience, never the page. */
const quietly = <T>(f: () => T, otherwise: T): T => {
  try {
    return f();
  } catch {
    return otherwise;
  }
};

export const tabStorage = {
  get: (key: string) => quietly(() => sessionStorage.getItem(key), null),
  /** False when it could not be kept. */
  set: (key: string, value: string) =>
    quietly(() => {
      sessionStorage.setItem(key, value);
      return true;
    }, false),
  remove: (key: string) => quietly(() => sessionStorage.removeItem(key), undefined),
};
