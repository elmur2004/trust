/** Field PWA bottom navigation (design system §5.2): اليوم، التاسكات، المخزن، العهدة، المزيد. */
import { roleAllows, type Action, type Role } from "@/lib/auth/permissions";

export type FieldIcon = "today" | "tasks" | "store" | "custody" | "more";

export interface FieldNavItem {
  key: FieldIcon; // i18n key under field.nav.*
  href: string;
  /** Shown when the role has any of these; empty = everyone in the field shell. */
  actions: Action[];
}

export const FIELD_NAV: FieldNavItem[] = [
  { key: "today", href: "/field", actions: [] },
  { key: "tasks", href: "/field/tasks", actions: ["task.complete"] },
  { key: "store", href: "/field/store", actions: ["stock.move"] },
  { key: "custody", href: "/field/custody", actions: ["custody.spend"] },
  { key: "more", href: "/field/more", actions: [] },
];

export function fieldNavFor(role: Role): FieldNavItem[] {
  return FIELD_NAV.filter((i) => i.actions.length === 0 || i.actions.some((a) => roleAllows(role, a)));
}
