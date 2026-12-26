import { EGYPT_IPV4, EGYPT_IPV6 } from "./egypt-ranges";

/** "41.32.0.1" → 690_028_545; null when it isn't a plain IPv4 address */
function v4(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.some((n) => n > 255) ? null : parts.reduce((sum, n) => sum * 256 + n, 0);
}

/** the eight 16-bit groups of an IPv6 address; null when it isn't one */
function v6(ip: string): number[] | null {
  if (!/^[0-9a-f:]+$/.test(ip) || !ip.includes(":")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const groups = (part: string) =>
    part === "" ? [] : part.split(":").map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  const head = groups(halves[0]!);
  const tail = halves.length === 2 ? groups(halves[1]!) : [];
  const gap = 8 - head.length - tail.length;
  if (halves.length === 2 ? gap < 1 : gap !== 0) return null;
  const all = [...head, ...Array<number>(halves.length === 2 ? gap : 0).fill(0), ...tail];
  return all.some(Number.isNaN) ? null : all;
}

const inV4 = (n: number, first: string, count: number) => {
  const start = v4(first)!;
  return n >= start && n < start + count;
};

function inV6(groups: number[], cidr: string): boolean {
  const [prefix, bits] = cidr.split("/") as [string, string];
  const net = v6(prefix)!;
  let left = Number(bits);
  for (let i = 0; i < 8 && left > 0; i++, left -= 16) {
    const mask = left >= 16 ? 0xffff : (0xffff << (16 - left)) & 0xffff;
    if ((groups[i]! & mask) !== (net[i]! & mask)) return false;
  }
  return true;
}

/** addresses that say nothing about the country: loopback, private, link-local, carrier NAT */
const LOCAL_V4: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 2 ** 24],
  ["10.0.0.0", 2 ** 24],
  ["100.64.0.0", 2 ** 22],
  ["127.0.0.0", 2 ** 24],
  ["169.254.0.0", 2 ** 16],
  ["172.16.0.0", 2 ** 20],
  ["192.168.0.0", 2 ** 16],
];
const LOCAL_V6 = ["::1/128", "fc00::/7", "fe80::/10"];

/**
 * Is this address registered in Egypt? `null` when it can't be told (missing, malformed, private), so the caller
 * never flags a check-in on a guess.
 */
export function isEgyptianIp(raw: string | null | undefined): boolean | null {
  const ip = raw
    ?.trim()
    .toLowerCase()
    .replace(/^::ffff:(?=\d+\.)/, "");
  if (!ip) return null;
  const n = v4(ip);
  if (n !== null) {
    if (LOCAL_V4.some(([first, count]) => inV4(n, first, count))) return null;
    return EGYPT_IPV4.some(([first, count]) => inV4(n, first, count));
  }
  const groups = v6(ip);
  if (!groups || groups.every((g) => g === 0)) return null;
  if (LOCAL_V6.some((cidr) => inV6(groups, cidr))) return null;
  return EGYPT_IPV6.some((cidr) => inV6(groups, cidr));
}
