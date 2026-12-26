"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { db } from "@/lib/db";
import { addHoliday, createSchedule, deleteSchedule, removeHoliday, saveSchedule } from "./calendar";
import { SETTING_GROUP_KEYS } from "./groups";
import { updateSettings } from "./service";

const any = z.record(z.string(), z.unknown());

export const saveSettingsAction = defineAction(
  z.object({ group: z.enum(SETTING_GROUP_KEYS as [string, ...string[]]), values: any }),
  async (ctx, i) => {
    const r = await updateSettings(db, ctx, i.group as (typeof SETTING_GROUP_KEYS)[number], i.values);
    revalidatePath("/settings", "layout");
    return r;
  },
);
export const addHolidayAction = defineAction(any, async (ctx, i) => {
  const r = await addHoliday(ctx, i);
  revalidatePath("/settings/calendar");
  return r;
});
export const removeHolidayAction = defineAction(any, async (ctx, i) => {
  const r = await removeHoliday(ctx, i);
  revalidatePath("/settings/calendar");
  return r;
});
export const saveScheduleAction = defineAction(any, async (ctx, i) => {
  const r = await saveSchedule(ctx, i);
  revalidatePath("/settings/calendar");
  return r;
});
export const createScheduleAction = defineAction(any, async (ctx, i) => {
  const r = await createSchedule(ctx, i);
  revalidatePath("/settings/calendar");
  return r;
});
export const deleteScheduleAction = defineAction(any, async (ctx, i) => {
  const r = await deleteSchedule(ctx, i);
  revalidatePath("/settings/calendar");
  return r;
});
