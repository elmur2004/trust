/** Work schedules: add, rename and delete one nobody uses. */
import { describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { buildUser } from "@/test/fixtures/users";
import { createSchedule, deleteSchedule, saveSchedule } from "../calendar";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return toProblem(e).body.code;
  }
};
const hours = { startTime: "10:00", endTime: "18:00", graceMinutes: 10, weekendDays: [5] };

describe("work schedules", () => {
  it("are added, renamed and deleted only when nobody uses them", async () => {
    const mgr: Ctx = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const acc: Ctx = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    expect(await code(createSchedule(acc, { name: "حراسة", ...hours }))).toBe("FORBIDDEN");
    const { scheduleId } = await createSchedule(mgr, { name: "حراسة", ...hours });
    expect(await code(createSchedule(mgr, { name: "حراسة", ...hours }))).toBe("SCHEDULE_EXISTS");
    const other = await createSchedule(mgr, { name: "نص يوم", ...hours });
    expect(await code(saveSchedule(mgr, { scheduleId: other.scheduleId, name: "حراسة", ...hours }))).toBe(
      "SCHEDULE_EXISTS",
    );
    await saveSchedule(mgr, { scheduleId, name: "حراسة ليلية", ...hours });
    expect((await db.workSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).name).toBe("حراسة ليلية");
    const e = await db.employee.create({
      data: { code: "EMP-S-1", fullName: "حارس", hireDate: new Date("2024-01-01"), scheduleId },
    });
    expect(await code(deleteSchedule(mgr, { scheduleId }))).toBe("SCHEDULE_IN_USE");
    await db.employee.update({ where: { id: e.id }, data: { scheduleId: null } });
    await deleteSchedule(mgr, { scheduleId });
    expect(await db.workSchedule.count({ where: { id: scheduleId } })).toBe(0);
  });
});
