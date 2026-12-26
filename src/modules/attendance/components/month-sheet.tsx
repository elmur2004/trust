"use client";
import { Download, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { TableScroller } from "@/components/trust/table-scroller";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { dmy } from "@/lib/time";
import type { MonthSheetData } from "../repo";
import { DayDialog, hoursOf, type DayKey } from "./day-dialog";

/** One mark per day, in the legend's order. Signs are the same everywhere; initials (null here) are in the messages. */
const DAY_MARKS = {
  PRESENT: "✓",
  LATE: null,
  ABSENT: null,
  INCOMPLETE: "?",
  LEAVE: null,
  MISSION: null,
  HOLIDAY: null,
  WEEKEND: "○",
} as const;
type DayMark = keyof typeof DAY_MARKS;
const CELL_TONE: Record<string, string> = {
  PRESENT: "text-success-600",
  LATE: "text-warning-700",
  ABSENT: "text-danger-600",
  INCOMPLETE: "text-warning-700",
  LEAVE: "text-info-600",
  MISSION: "text-info-600",
};

export function MonthSheet({
  sheet,
  canManage,
  isOwner,
}: {
  sheet: MonthSheetData;
  canManage: boolean;
  isOwner: boolean;
}) {
  const t = useTranslations("attendance");
  const [open, setOpen] = useState<DayKey | null>(null);
  const days = Object.keys(DAY_MARKS) as DayMark[];
  const letters: Record<string, string> = Object.fromEntries(
    days.map((s) => [s, DAY_MARKS[s] ?? t(`sheet.marks.${s as "LATE" | "ABSENT" | "LEAVE" | "MISSION" | "HOLIDAY"}`)]),
  );
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button asChild variant="secondary">
          <a href={`/api/attendance/sheet?month=${sheet.month}`} download>
            <Download aria-hidden />
            {t("sheet.export")}
          </a>
        </Button>
      </div>
      <Card className="overflow-clip p-0 md:p-0">
        <TableScroller label={t("sheet.title")}>
          <table className="min-w-full border-collapse text-xs">
            <caption className="sr-only">{t("sheet.title")}</caption>
            <thead>
              <tr className="bg-ink-100">
                <th scope="col" className="sticky start-0 z-10 bg-ink-100 px-3 py-2 text-start font-medium">
                  {t("board.person")}
                </th>
                {sheet.dates.map((d) => (
                  <th key={d} scope="col" className="px-1 py-2 text-center font-medium tabular">
                    {Number(d.slice(8))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => (
                <tr key={r.employee.id} className="border-t border-ink-100">
                  <th
                    scope="row"
                    className="sticky start-0 z-10 max-w-36 truncate bg-surface px-3 py-2 text-start font-normal sm:max-w-none"
                  >
                    {r.employee.fullName}
                  </th>
                  {r.days.map((d, k) => {
                    const label = [
                      r.employee.fullName,
                      dmy(sheet.dates[k]!),
                      d ? t(`dayStatus.${d.status}`) : t("sheet.noData"),
                      d?.manualBy ? t("sheet.corrected", { name: d.manualBy }) : null,
                      d?.exceptions ? t("sheet.exceptions", { n: d.exceptions }) : null,
                    ]
                      .filter(Boolean)
                      .join(" — ");
                    return (
                      <td key={k} className="p-0 text-center">
                        <button
                          type="button"
                          aria-label={label}
                          title={label}
                          onClick={() => setOpen({ employeeId: r.employee.id, workDate: sheet.dates[k]! })}
                          className={`relative grid size-11 place-items-center rounded-control hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 ${d ? (CELL_TONE[d.status] ?? "text-ink-500") : "text-ink-500"}`}
                        >
                          <span aria-hidden>{d ? (letters[d.status] ?? "") : "–"}</span>
                          {d?.manualBy ? (
                            <Pencil aria-hidden className="absolute end-0.5 top-0.5 size-3 text-ink-500" />
                          ) : null}
                          {d?.exceptions ? (
                            <span aria-hidden className="absolute bottom-1 size-1.5 rounded-full bg-danger-600" />
                          ) : null}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroller>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-xs text-ink-700">
          {days.map((s) => (
            <li key={s}>
              <span aria-hidden className={`inline-block min-w-4 font-medium ${CELL_TONE[s] ?? "text-ink-500"}`}>
                {letters[s]}
              </span>{" "}
              {t(`dayStatus.${s}`)}
            </li>
          ))}
          <li>
            <span aria-hidden className="me-1.5 inline-block size-1.5 rounded-full bg-danger-600 align-middle" />
            {t("sheet.exceptionMark")}
          </li>
          <li>
            <Pencil aria-hidden className="me-1 inline-block size-3 align-middle" />
            {t("sheet.correctedMark")}
          </li>
        </ul>
      </Card>
      <Card className="overflow-clip p-0 md:p-0">
        <h2 className="px-4 pt-4 pb-3 font-medium text-ink-900">{t("totals.title")}</h2>
        <Table stack caption={t("totals.title")}>
          <THead>
            <tr>
              <Th>{t("board.person")}</Th>
              {TOTALS.map((k) => (
                <Th key={k}>{t(`totals.${k}`)}</Th>
              ))}
            </tr>
          </THead>
          <TBody>
            {sheet.rows.map((r) => {
              const x = r.totals;
              const value: Record<(typeof TOTALS)[number], string | number> = {
                worked: x.worked,
                onTime: x.onTime,
                late: x.late,
                lateMinutes: x.lateMinutes,
                absent: x.absent,
                leave: x.leave,
                mission: x.mission,
                travel: hoursOf(x.travelMinutes),
                pings: t("totals.pingsValue", x.pings),
                confirmed: x.confirmed,
              };
              return (
                <Tr key={r.employee.id}>
                  <Td lead className="font-medium text-ink-900">
                    {r.employee.fullName}
                  </Td>
                  {TOTALS.map((k) => (
                    <Td key={k} className="tabular" label={t(`totals.${k}`)}>
                      {value[k]}
                    </Td>
                  ))}
                </Tr>
              );
            })}
          </TBody>
        </Table>
      </Card>
      {open ? <DayDialog day={open} canManage={canManage} isOwner={isOwner} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

const TOTALS = [
  "worked",
  "onTime",
  "late",
  "lateMinutes",
  "absent",
  "leave",
  "mission",
  "travel",
  "pings",
  "confirmed",
] as const;
