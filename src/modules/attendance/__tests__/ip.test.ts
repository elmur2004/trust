import { describe, expect, it } from "vitest";
import { EGYPT_IPV4, EGYPT_IPV6 } from "../egypt-ranges";
import { isEgyptianIp } from "../ip";

describe("isEgyptianIp", () => {
  it("knows addresses registered in Egypt, first and last of a block", () => {
    expect(isEgyptianIp("41.32.0.0")).toBe(true);
    expect(isEgyptianIp("41.47.255.255")).toBe(true);
    expect(isEgyptianIp("::ffff:41.32.10.20")).toBe(true);
    expect(isEgyptianIp(` ${EGYPT_IPV6[0]!.split("/")[0]!.toUpperCase()}1 `)).toBe(true);
  });

  it("flags addresses registered elsewhere", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "185.60.216.35", "2001:4860:4860::8888"])
      expect(isEgyptianIp(ip), ip).toBe(false);
  });

  it("says nothing about private, loopback, carrier-NAT, missing or malformed addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.31.0.1",
      "192.168.1.5",
      "100.64.0.9",
      "169.254.1.1",
      "::1",
      "fe80::1",
      "fd00::5",
      "",
      null,
      undefined,
      "unknown",
      "300.1.1.1",
      "1:2:3",
      "::",
      "a::b::c",
    ])
      expect(isEgyptianIp(ip), String(ip)).toBeNull();
  });

  it("the table is sorted, without overlaps, and has the big operators' blocks", () => {
    const toInt = (ip: string) => ip.split(".").reduce((sum, p) => sum * 256 + Number(p), 0);
    for (let i = 1; i < EGYPT_IPV4.length; i++) {
      const [prev, count] = EGYPT_IPV4[i - 1]!;
      expect(toInt(prev) + count, EGYPT_IPV4[i]![0]).toBeLessThan(toInt(EGYPT_IPV4[i]![0]));
    }
    expect(EGYPT_IPV4.reduce((sum, [, count]) => sum + count, 0)).toBeGreaterThan(5_000_000);
  });
});
