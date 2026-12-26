/**
 * The unit tests run without a DOM. A screen's own logic (what a key, a blur or a button does) is still driven here:
 * React's hooks are replaced by plain slots, the component is called as a function, and the test reads the elements it
 * returned and calls their handlers. Use with `vi.mock("react", …hookImpl)`. Child components are not rendered.
 */
let slots: any[] = [];
let at = 0;
let effects: (() => unknown)[] = [];

const slot = (init: () => any) => {
  const i = at++;
  if (i >= slots.length) slots[i] = init();
  return i;
};

export const hookImpl = {
  useState(init: any) {
    const i = slot(() => (typeof init === "function" ? init() : init));
    return [slots[i], (v: any) => void (slots[i] = typeof v === "function" ? v(slots[i]) : v)];
  },
  useRef: (init: any) => slots[slot(() => ({ current: init }))],
  useEffect: (fn: () => unknown) => void effects.push(fn),
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
};

/** A new screen: forget the state of the one before. */
export const reset = () => void (slots = []);

export function render<P>(component: (props: P) => unknown, props: P): any {
  at = 0;
  effects = [];
  const tree = component(props);
  effects.forEach((f) => f());
  return tree;
}

/** Every element of the tree (depth first) that the test picks. */
export function find(node: any, pick: (el: { type: any; props: any }) => boolean): any[] {
  if (Array.isArray(node)) return node.flatMap((n) => find(n, pick));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  return [...(pick(node) ? [node] : []), ...find(node.props.children, pick)];
}

/** The text directly inside an element (translation keys, in these tests). */
export const textOf = (node: any): string =>
  Array.isArray(node) ? node.map(textOf).join("") : typeof node === "string" ? node : "";

export const settle = () => new Promise((r) => setTimeout(r, 0));

/** `useTranslations()` that answers with the key. */
export const keyTranslator = () => Object.assign((k: string) => k, { has: () => true });
