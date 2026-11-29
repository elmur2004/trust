import { describe, expect, it } from "vitest";
import { Decimal } from "@/lib/money";
import { redact } from "./audit";

describe("audit redact", () => {
  it("removes secrets at any depth and keeps the rest", () => {
    expect(
      redact({
        role: "OWNER",
        password: "x",
        nested: { token: "t", ok: 1 },
        list: [{ oneTimePassword: "p" }],
      }),
    ).toEqual({
      role: "OWNER",
      password: "[redacted]",
      nested: { token: "[redacted]", ok: 1 },
      list: [{ oneTimePassword: "[redacted]" }],
    });
  });

  it("serialises Decimals and Dates through toJSON, BigInt as a string", () => {
    expect(redact({ total: new Decimal("125000.50"), at: new Date("2026-11-28T00:00:00Z"), n: BigInt(7) })).toEqual({
      total: "125000.5",
      at: "2026-11-28T00:00:00.000Z",
      n: "7",
    });
  });

  it("redacts keys that contain secret words", () => {
    const r = redact({
      newPassword: "a",
      currentPassword: "b",
      sessionToken: "c",
      apiKey: "d",
      totpSecret: "e",
      backupCodes: ["f"],
      otp: "g",
      role: "OWNER",
    });
    expect(r).toEqual({
      newPassword: "[redacted]",
      currentPassword: "[redacted]",
      sessionToken: "[redacted]",
      apiKey: "[redacted]",
      totpSecret: "[redacted]",
      backupCodes: "[redacted]",
      otp: "[redacted]",
      role: "OWNER",
    });
  });
});
