/**
 * Office fingerprint import (docs/modules/06-attendance-geofence.md "Office staff"): XLSX/CSV export → raw rows kept,
 * punches normalised per employee per Cairo work date, only problems shown. Dry run outside a transaction; commit in
 * one locked transaction (same file twice → 409; overlapping files add only new punches).
 */
import "server-only";
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { audit } from "@/lib/audit";
import { normalizeArabic } from "@/lib/arabic";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toLatinDigits } from "@/lib/digits";
import { Conflict, Validation } from "@/lib/errors";
import { addDays, asDbDate, cairoTimeToUtc, workDateOf } from "@/lib/time";
import { deriveDayInTx } from "./core";
import { isWorkingDay, normalizePunches, punchProblems, type Punch } from "./rules";
import { PAYROLL_FROZEN } from "@/modules/payroll/frozen";

const MAX_ROWS = 20_000;

const ALIASES = {
  ref: [
    "ac no",
    "acno",
    "ac-no",
    "user id",
    "userid",
    "id",
    "no",
    "emp no",
    "enroll id",
    "رقم",
    "الرقم",
    "كود",
    "رقم الموظف",
  ],
  datetime: ["time", "date/time", "datetime", "check time", "checktime", "التاريخ والوقت", "الوقت والتاريخ"],
  date: ["date", "التاريخ"],
  clock: ["clock", "hour", "الساعه", "الوقت"],
  state: ["state", "status", "in/out", "check type", "type", "الحاله", "النوع", "حركه"],
};

const norm = (h: string) =>
  normalizeArabic(String(h))
    .replace(/[_\-.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function cellString(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  // Excel stores wall-clock date-times; exceljs gives them as UTC Dates with the wall-clock fields
  if (v instanceof Date) {
    const iso = v.toISOString();
    // a time-only Excel cell is a date on 1899-12-30/31: keep the clock (seconds included)
    if (iso.startsWith("1899-12-30") || iso.startsWith("1899-12-31")) return iso.slice(11, 19);
    return iso.slice(0, 19).replace("T", " ");
  }
  if (typeof v === "object" && "result" in v) return cellString(v.result as ExcelJS.CellValue);
  if (typeof v === "object" && "richText" in v) return v.richText.map((r) => r.text).join("");
  if (typeof v === "object" && "text" in v) return String(v.text);
  return String(v);
}

/** "2026-11-29 08:58", "29/11/2026 8:58 PM", "2026/11/29 08:58:10" → Cairo wall clock → UTC Date. */
export function parseWallClock(dateText: string, timeText?: string): Date | null {
  // a "time" column that already holds the full date-time wins over the date column
  if (timeText && /\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/.test(toLatinDigits(timeText))) return parseWallClock(timeText);
  // with a separate time column only the date part of the date cell counts
  const datePart = timeText ? toLatinDigits(dateText).trim().split(/[ T]/)[0]! : dateText;
  const t = toLatinDigits(`${datePart} ${timeText ?? ""}`)
    .trim()
    .replace(/\s+/g, " ");
  const m = t.match(/^(\d{1,4})[-/](\d{1,2})[-/](\d{1,4})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|ص|م)?/i);
  if (!m) return null;
  let [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (m[1]!.length <= 2 && m[3]!.length === 4) [y, mo, d] = [Number(m[3]), Number(m[2]), Number(m[1])]; // dd/mm/yyyy
  let h = Number(m[4]);
  const mer = m[7]?.toUpperCase();
  if ((mer === "PM" || mer === "م") && h < 12) h += 12;
  if ((mer === "AM" || mer === "ص") && h === 12) h = 0;
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || Number(m[5]) > 59) return null;
  const ymd = `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const at = cairoTimeToUtc(ymd, `${String(h).padStart(2, "0")}:${m[5]}`);
  if (Number.isNaN(at.getTime()) || workDateOf(at) !== ymd) return null; // 31/02 etc.
  if (at.getTime() > Date.now() + 24 * 3600_000) return null; // no punches from the future
  if (m[6]) at.setUTCSeconds(Number(m[6]));
  return at;
}

const direction = (s: string): Punch["direction"] => {
  const v = norm(s);
  if (!v) return null;
  if (/^(c\/in|check in|in|0|دخول|حضور)$/.test(v)) return "IN";
  if (/^(c\/out|check out|out|1|خروج|انصراف)$/.test(v)) return "OUT";
  return null;
};

export interface ParsedFile {
  sha256: string;
  punches: (Punch & { raw: Record<string, string> })[];
  errors: { row: number; message: string }[];
  periodFrom: string | null;
  periodTo: string | null;
}

export async function parseFingerprintFile(buf: Buffer, filename: string): Promise<ParsedFile> {
  const wb = new ExcelJS.Workbook();
  if (filename.toLowerCase().endsWith(".csv")) {
    const { Readable } = await import("node:stream");
    // keep every cell as text: exceljs would turn dates into local-time Dates and "00123" into 123
    await wb.csv.read(Readable.from(buf), { map: (v: unknown) => v } as never);
  } else {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  }
  const ws = wb.worksheets[0];
  if (!ws) throw Validation("الملف فاضي", [{ message: "EMPTY_FILE" }]);
  if (ws.rowCount > MAX_ROWS + 1) throw Validation("الملف كبير قوي", [{ message: "TOO_MANY_ROWS" }]);
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (c, col) => (cells[col - 1] = cellString(c.value).trim()));
    rows.push(Array.from({ length: cells.length }, (_, i) => cells[i] ?? ""));
  });
  const [headers = [], ...data] = rows;
  const h = headers.map(norm);
  const find = (keys: string[]) => h.findIndex((x) => keys.some((k) => x === norm(k)));
  const col = {
    ref: find(ALIASES.ref),
    datetime: find(ALIASES.datetime),
    date: find(ALIASES.date),
    clock: find(ALIASES.clock),
    state: find(ALIASES.state),
  };
  if (col.ref < 0 || (col.datetime < 0 && col.date < 0))
    throw Validation("مش لاقي عمود رقم الموظف أو التاريخ في الملف", [{ message: "FINGERPRINT_COLUMNS" }]);
  const punches: ParsedFile["punches"] = [];
  const errors: ParsedFile["errors"] = [];
  data.forEach((r, k) => {
    const ref = toLatinDigits(r[col.ref] ?? "").trim();
    if (!ref) return;
    const dt =
      col.datetime >= 0 && col.date < 0
        ? parseWallClock(r[col.datetime] ?? "")
        : parseWallClock(r[col.date] ?? "", col.clock >= 0 ? r[col.clock] : r[col.datetime]);
    if (!dt) {
      errors.push({ row: k + 2, message: "INVALID_DATE" });
      return;
    }
    punches.push({
      ref,
      at: dt,
      direction: col.state >= 0 ? direction(r[col.state] ?? "") : null,
      raw: Object.fromEntries(headers.map((x, i) => [x, r[i] ?? ""])),
    });
  });
  // exact duplicates (same person, same instant — the device exported the row twice) are one punch
  const seen = new Set<string>();
  for (let k = punches.length - 1; k >= 0; k--) {
    const key = `${punches[k]!.ref}|${punches[k]!.at.getTime()}`;
    if (seen.has(key)) punches.splice(k, 1);
    else seen.add(key);
  }
  const dates = punches.map((p) => workDateOf(p.at)).sort();
  return {
    sha256: createHash("sha256").update(buf).digest("hex"),
    punches,
    errors,
    periodFrom: dates[0] ?? null,
    periodTo: dates.at(-1) ?? null,
  };
}

async function employeesByRef(refs: string[]) {
  const rows = await db.employee.findMany({
    where: { fingerprintId: { in: refs } },
    select: {
      id: true,
      fingerprintId: true,
      fullName: true,
      schedule: { select: { startTime: true, endTime: true, graceMinutes: true, weekendDays: true } },
    },
  });
  return new Map(rows.map((e) => [e.fingerprintId!, e]));
}

/** Dry run: problems per employee-day and unknown refs; nothing is written. */
export async function previewFingerprint(ctx: Ctx, buf: Buffer, filename: string) {
  assertCan(ctx, "attendance.importFingerprint");
  const f = await parseFingerprintFile(buf, filename);
  const dup = await db.fingerprintImport.findUnique({ where: { fileSha256: f.sha256 }, select: { importedAt: true } });
  const emps = await employeesByRef([...new Set(f.punches.map((p) => p.ref))]);
  const days = normalizePunches(f.punches);
  return {
    alreadyImported: !!dup,
    rows: f.punches.length,
    errors: f.errors,
    periodFrom: f.periodFrom,
    periodTo: f.periodTo,
    unknownRefs: [...new Set(f.punches.map((p) => p.ref).filter((r) => !emps.has(r)))],
    problems: days
      .map((d) => ({
        ref: d.ref,
        employee: emps.get(d.ref)?.fullName ?? null,
        workDate: d.workDate,
        first: d.punches[0]?.at.toISOString() ?? null,
        last: d.punches.length > 1 ? d.punches.at(-1)!.at.toISOString() : null,
        duplicates: d.duplicates.length,
        problems: punchProblems(d, emps.get(d.ref)?.schedule ?? null),
      }))
      .filter((d) => d.problems.length > 0 || d.duplicates > 0),
  };
}

/** Commit: raw rows kept (duplicates flagged), problem exceptions raised, days derived (absences included). */
export async function commitFingerprint(ctx: Ctx, buf: Buffer, filename: string) {
  assertCan(ctx, "attendance.importFingerprint");
  const f = await parseFingerprintFile(buf, filename);
  if (!f.periodFrom || !f.periodTo) throw Validation("مفيش بصمات في الملف", [{ message: "EMPTY_FILE" }]);
  const emps = await employeesByRef([...new Set(f.punches.map((p) => p.ref))]);
  const days = normalizePunches(f.punches);
  // near-duplicates (≤ 2 min after a kept punch) are flagged by identity, never the kept punch itself
  const dupSet = new Set<Punch>(days.flatMap((d) => d.duplicates));
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fp-import'), 0)`;
      const exists = await tx.fingerprintImport.findUnique({ where: { fileSha256: f.sha256 }, select: { id: true } });
      if (exists) throw Conflict("ALREADY_IMPORTED", "الملف ده اتسجل قبل كده");
      const imp = await tx.fingerprintImport.create({
        data: {
          fileName: filename.slice(0, 200),
          fileSha256: f.sha256,
          periodFrom: asDbDate(f.periodFrom!),
          periodTo: asDbDate(f.periodTo!),
          rowCount: f.punches.length,
          importedById: ctx.userId,
        },
        select: { id: true },
      });
      const created = await tx.fingerprintRow.createMany({
        data: f.punches.map((p) => ({
          importId: imp.id,
          employeeId: emps.get(p.ref)?.id ?? null,
          rawEmployeeRef: p.ref,
          punchedAt: p.at,
          direction: p.direction,
          raw: p.raw,
          isDuplicate: dupSet.has(p),
        })),
        skipDuplicates: true,
      });
      // every (employee, date) of the period is derived: absences, lateness and punch problems over all stored punches
      // every active fingerprint employee is derived (someone absent all period has no rows in the file), from the
      // previous import's last day (it was "today" then, so not final) to the end of this file (≤ 31 days back)
      const prev = await tx.fingerprintImport.findFirst({
        where: { id: { not: imp.id } },
        orderBy: { importedAt: "desc" },
        select: { periodTo: true },
      });
      const prevEnd = prev?.periodTo.toISOString().slice(0, 10);
      const floor = addDays(f.periodFrom!, -31);
      const from = prevEnd && prevEnd < f.periodFrom! ? (prevEnd > floor ? prevEnd : floor) : f.periodFrom!;
      const office = await tx.employee.findMany({
        where: { isActive: true, fingerprintId: { not: null } },
        orderBy: { id: "asc" },
        select: {
          id: true,
          fingerprintId: true,
          schedule: { select: { startTime: true, endTime: true, graceMinutes: true, weekendDays: true } },
        },
      });
      const pairs: [string, string][] = [];
      for (const emp of office)
        for (let d = from; d <= f.periodTo!; d = addDays(d, 1))
          if (
            isWorkingDay(d, emp.schedule, false, false) ||
            days.some((x) => x.ref === emp.fingerprintId && x.workDate === d)
          )
            pairs.push([emp.id, d]);
      // days inside an approved or locked payroll run are frozen: the rows are kept, the days are not re-derived
      const locked = await tx.payrollRun.findMany({
        where: {
          status: { in: [...PAYROLL_FROZEN] },
          periodTo: { gte: asDbDate(from) },
          periodFrom: { lte: asDbDate(f.periodTo!) },
        },
        select: { periodFrom: true, periodTo: true },
      });
      const isLocked = (d: string) => locked.some((r) => asDbDate(d) >= r.periodFrom && asDbDate(d) <= r.periodTo);
      let skipped = 0;
      for (const [empId, d] of pairs) {
        if (isLocked(d)) {
          skipped += 1;
          continue;
        }
        await deriveDayInTx(tx, empId, d, { final: d < workDateOf(new Date()) });
      }
      await audit(tx, {
        actorId: ctx.userId,
        action: "attendance.fingerprint.import",
        entityType: "FingerprintImport",
        entityId: imp.id,
        after: {
          fileName: filename,
          rows: f.punches.length,
          inserted: created.count,
          period: [f.periodFrom, f.periodTo],
        },
      });
      return {
        importId: imp.id,
        rows: f.punches.length,
        inserted: created.count,
        days: pairs.length - skipped,
        skippedLocked: skipped,
      };
    },
    { timeout: 120_000 },
  );
}
