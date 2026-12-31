/**
 * A measurement typed as a sum ("3.6+4.2*2", "(1.2+0.8)*3", "=7.5/2"): what it comes to, in the three decimals of a
 * quantity. Null when the text is not a sum, a plain number included. Read by hand, never handed to `eval`.
 */
import { normalizeNumberInput, toLatinDigits } from "./digits";
import { D, round3, type Decimal } from "./money";

const MAX_LENGTH = 100;
const NUMBER = /^(\d+(\.\d*)?|\.\d+)$/;
const TOKENS = /[+\-*/()]|[^+\-*/()]+/g;

export function evalSum(text: string): string | null {
  const plain = toLatinDigits(text)
    .replace(/\u066B/g, ".")
    .replace(/[×xX]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-")
    .trim()
    .replace(/^=/, "");
  if (plain.length > MAX_LENGTH || !/[+\-*/]/.test(plain)) return null;
  const tokens = (plain.match(TOKENS) ?? []).map((x) => x.trim()).filter(Boolean);
  let at = 0;
  const fail = () => new Error("NOT_A_SUM");
  const number = (): Decimal => {
    const token = tokens[at++];
    if (token === "-") return number().neg();
    if (token === "(") {
      const inside = total();
      if (tokens[at++] !== ")") throw fail();
      return inside;
    }
    // "3 4" is two numbers with nothing between them, "12,5" a decimal comma nobody can tell from thousands
    const value = token === undefined || /\d\s+\d/.test(token) ? "" : normalizeNumberInput(token);
    if (!NUMBER.test(value)) throw fail();
    return D(value);
  };
  const product = (): Decimal => {
    let x = number();
    while (tokens[at] === "*" || tokens[at] === "/") {
      const over = tokens[at++] === "/";
      const y = number();
      if (over && y.isZero()) throw fail();
      x = over ? x.div(y) : x.times(y);
    }
    return x;
  };
  const total = (): Decimal => {
    let x = product();
    while (tokens[at] === "+" || tokens[at] === "-") x = tokens[at++] === "+" ? x.plus(product()) : x.minus(product());
    return x;
  };
  try {
    const value = total();
    return at === tokens.length ? round3(value).toFixed() : null;
  } catch {
    return null;
  }
}
