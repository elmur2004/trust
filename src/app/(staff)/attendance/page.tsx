import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { AttendanceBoard } from "@/modules/attendance/components/staff";
import { attendanceBoard } from "@/modules/attendance/repo";

export const generateMetadata = titleFrom("attendance", "title");

export default async function AttendancePage() {
  const ctx = await requirePermission("attendance.view");
  return <AttendanceBoard board={await attendanceBoard(ctx)} canManage={can(ctx, "attendance.manage")} />;
}
