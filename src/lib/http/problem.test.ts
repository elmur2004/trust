import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Conflict, Forbidden, Locked, NotFound } from "@/lib/errors";
import { isLogged, toProblem } from "./problem";

describe("toProblem", () => {
  it("maps domain errors to their status and code", () => {
    expect(toProblem(Forbidden())).toMatchObject({ status: 403, body: { ok: false, code: "FORBIDDEN" } });
    expect(toProblem(NotFound("المشروع"))).toMatchObject({ status: 404, body: { messageAr: "المشروع مش موجود" } });
    expect(toProblem(Locked())).toMatchObject({ status: 423, body: { code: "LOCKED" } });
    expect(toProblem(Conflict("STOCK_SHORT", "x", { have: "1" }))).toMatchObject({
      status: 409,
      body: { code: "STOCK_SHORT", details: { have: "1" } },
    });
  });

  it("maps zod errors to 422 with field paths", () => {
    const r = z.object({ name: z.string().min(2) }).safeParse({ name: "a" });
    expect(r.success).toBe(false);
    const p = toProblem(r.error);
    expect(p.status).toBe(422);
    expect(p.body.code).toBe("VALIDATION");
    expect(p.body.details).toEqual([expect.objectContaining({ path: "name" })]);
  });

  it("maps Prisma known errors by code", () => {
    const prismaErr = (code: string) => Object.assign(new Error("prisma"), { code });
    expect(toProblem(prismaErr("P2002")).status).toBe(409);
    expect(toProblem(prismaErr("P2025")).status).toBe(404);
    expect(toProblem(prismaErr("P2034")).body.code).toBe("RETRY");
    // a figure past its column: what was typed is wrong, not the server
    expect(toProblem(prismaErr("P2020"))).toMatchObject({ status: 422, body: { code: "NUMBER_TOO_LARGE" } });
    // told to the person, and to us: the figure may be a sum we made
    expect(["P2020", "P9999", "P2002"].map((c) => isLogged(toProblem(prismaErr(c))))).toEqual([true, true, false]);
  });

  it("maps DB immutability trigger errors to 423 LOCKED", () => {
    const p = toProblem(new Error("db error: immutable: payroll run r1 is LOCKED; it cannot be changed or deleted"));
    expect(p).toMatchObject({ status: 423, body: { code: "LOCKED" } });
  });

  it("hides unknown errors behind a generic 500", () => {
    const p = toProblem(new Error("secret stack detail"));
    expect(p).toMatchObject({ status: 500, body: { code: "INTERNAL" } });
    expect(JSON.stringify(p.body)).not.toContain("secret");
  });
});
