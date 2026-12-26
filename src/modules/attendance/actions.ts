"use server";
import { revalidatePath } from "next/cache";
import { defineAction } from "@/lib/actions/define-action";
import { releasePunches } from "./fingerprint";
import * as office from "./office";
import { dayDetail } from "./repo";
import {
  addLeaveInput,
  cancelManualInput,
  closeSessionInput,
  dayInput,
  decideExceptionInput,
  deleteLeaveInput,
  deviceIdInput,
  manualDayInput,
  releasePunchesInput,
} from "./schema";
import * as svc from "./service";

/** Attendance screens and the employee page both show what these writes change. */
const refresh = () => {
  revalidatePath("/attendance", "layout");
  revalidatePath("/hr/employees/[id]", "page");
};

export const decideExceptionAction = defineAction(decideExceptionInput, async (ctx, i) => {
  const r = await svc.decideException(ctx, i);
  refresh();
  return r;
});

export const closeSessionAction = defineAction(closeSessionInput, async (ctx, i) => {
  const r = await svc.closeSessionAsManager(ctx, i);
  refresh();
  return r;
});

export const addLeaveAction = defineAction(addLeaveInput, async (ctx, i) => {
  const r = await office.addLeave(ctx, i);
  refresh();
  return r;
});

export const deleteLeaveAction = defineAction(deleteLeaveInput, async (ctx, i) => {
  const r = await office.deleteLeave(ctx, i);
  refresh();
  return r;
});

export const saveManualDayAction = defineAction(manualDayInput, async (ctx, i) => {
  const r = await office.saveManualDay(ctx, i);
  refresh();
  return r;
});

export const cancelManualDayAction = defineAction(cancelManualInput, async (ctx, i) => {
  const r = await office.cancelManualDay(ctx, i);
  refresh();
  return r;
});

export const approveDeviceAction = defineAction(deviceIdInput, async (ctx, i) => {
  const r = await office.approveDevice(ctx, i);
  refresh();
  return r;
});

export const revokeDeviceAction = defineAction(deviceIdInput, async (ctx, i) => {
  const r = await office.revokeDevice(ctx, i);
  refresh();
  return r;
});

export const releasePunchesAction = defineAction(releasePunchesInput, async (ctx, i) => {
  const r = await releasePunches(ctx, i);
  refresh();
  return r;
});

/** One cell of the month sheet (read). */
export const attendanceDayAction = defineAction(dayInput, (ctx, i) => dayDetail(ctx, i.employeeId, i.workDate));
