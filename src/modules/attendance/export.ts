/** The month sheet as an Excel file: the grid, each person's totals, and the days with their times. */
import "server-only";
import ExcelJS from "exceljs";
import type { Ctx } from "@/lib/auth/permissions";
import { cairoHm, dmy } from "@/lib/time";
import { monthSheet } from "./repo";

const STATUS_AR: Record<string, string> = {
  PRESENT: "حاضر",
  LATE: "متأخر",
  ABSENT: "غايب",
  LEAVE: "إجازة",
  MISSION: "مأمورية",
  WEEKEND: "إجازة أسبوعية",
  HOLIDAY: "عطلة رسمية",
  INCOMPLETE: "يوم ناقص",
};
const SOURCE_AR: Record<string, string> = { FIELD: "الموبايل", FINGERPRINT: "البصمة", MANUAL: "المكتب" };

export async function monthSheetXlsx(ctx: Ctx, month: string) {
  const sheet = await monthSheet(ctx, month); // asserts attendance.view
  const wb = new ExcelJS.Workbook();
  const add = (name: string, head: (string | number)[], rows: (string | number)[][], widths: number[]) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: "frozen", ySplit: 1, xSplit: 1 }] });
    ws.addRow(head).font = { bold: true };
    ws.addRows(rows);
    ws.columns.forEach((c, i) => (c.width = widths[i] ?? widths.at(-1)));
  };
  add(
    "كشف الشهر",
    ["الموظف", ...sheet.dates.map((d) => Number(d.slice(8)))],
    sheet.rows.map((r) => [r.employee.fullName, ...r.days.map((d) => (d ? (STATUS_AR[d.status] ?? "") : ""))]),
    [28, 12],
  );
  add(
    "الإجماليات",
    [
      "الموظف",
      "الكود",
      "أيام الحضور",
      "في الميعاد",
      "أيام التأخير",
      "دقايق التأخير",
      "الغياب",
      "الإجازات",
      "المأموريات",
      "دقايق التنقل",
      "تأكيد المكان: في الميعاد",
      "تأكيد المكان: متأخر",
      "تأكيد المكان: فايت",
      "استثناءات متأكدة",
    ],
    sheet.rows.map((r) => {
      const t = r.totals;
      return [
        r.employee.fullName,
        r.employee.code,
        t.worked,
        t.onTime,
        t.late,
        t.lateMinutes,
        t.absent,
        t.leave,
        t.mission,
        t.travelMinutes,
        t.pings.ok,
        t.pings.late,
        t.pings.missed,
        t.confirmed,
      ];
    }),
    [28, 16],
  );
  add(
    "الأيام",
    ["الموظف", "التاريخ", "الحالة", "الحضور", "الانصراف", "دقايق الشغل", "دقايق التأخير", "دقايق التنقل", "المصدر"],
    sheet.rows.flatMap((r) =>
      r.days.flatMap((d, i) =>
        d
          ? [
              [
                r.employee.fullName,
                dmy(sheet.dates[i]!),
                STATUS_AR[d.status] ?? "",
                d.firstIn ? cairoHm(d.firstIn) : "",
                d.lastOut ? cairoHm(d.lastOut) : "",
                d.workedMinutes,
                d.lateMinutes,
                d.travelMinutes,
                d.manualBy ? `تعديل ${d.manualBy}` : d.firstIn || d.lastOut ? (SOURCE_AR[d.source] ?? "") : "",
              ],
            ]
          : [],
      ),
    ),
    [28, 14],
  );
  return { filename: `attendance-${month}.xlsx`, buf: Buffer.from(await wb.xlsx.writeBuffer()) };
}
