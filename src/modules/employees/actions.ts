"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import * as svc from "./service";

/** The service parses its own input (zod there owns the rules). */
const any = z.record(z.string(), z.unknown());
const refresh = () => revalidatePath("/hr/employees", "layout");

export const createEmployeeAction = defineAction(any, async (ctx, i) => {
  const r = await svc.createEmployee(ctx, i);
  refresh();
  return r;
});
export const updateEmployeeAction = defineAction(any, async (ctx, i) => {
  const r = await svc.updateEmployee(ctx, i);
  refresh();
  return r;
});
export const addSalaryAction = defineAction(any, async (ctx, i) => {
  const r = await svc.addSalary(ctx, i);
  refresh();
  return r;
});
export const voidSalaryAction = defineAction(any, async (ctx, i) => {
  const r = await svc.voidSalary(ctx, i);
  refresh();
  return r;
});
