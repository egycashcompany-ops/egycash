// THE ATTENDANCE CSV — and it is the SHEET, not a query over day documents.
//
// What it used to be: `AttendanceDayModel.find(filter).sort({ workDate, employeeId }).cursor()`,
// emitting the §15.1 feed columns. That shape had three defects and they were all the same defect
// wearing different clothes — IT ASKED THE DATABASE A QUESTION THE SCREEN DOES NOT ASK.
//
//   · A person with no stored row had no line in the file, while the screen showed them. The
//     branch servers recompute only the employees who scanned, so the people a supervisor exports
//     a day to look at — the ones who did not turn up — were precisely the ones missing.
//   · The statuses were the STORED ones, so a legacy `dayOff` row read «يوم راحة» in the file
//     while the screen beside it, which resolves the day, read «حاضر» over the same scans.
//   · The order was by employee code, so the file could not be the thing the reader was looking at
//     however they had sorted, filtered or searched it.
//
// So it resolves the days through `dayRecordService`, by the same call the screens make, and then
// formats them with `attendance-report.ts`. One resolution, one vocabulary, one order.
//
// IT IS STILL STREAMED, and still PER DATE. A day of the sheet resolves every employed person on
// it, so a 92-day export must never hold 92 days of rows at once: the loop resolves one date,
// writes it, and lets it go. Memory is one branch-day whatever the range, which is what makes the
// range cap a policy rather than a safety limit.
//
// Audited after the stream completes, like every export here (the F1 shape): a download the client
// abandoned is audited too, with the rows that reached it.
import { type Response } from 'express';
import {
  statusByArrival,
  type AttendanceEmployeeDayDto,
  type AttendanceEmployeeReportDto,
  type AttendancePeriodReportDto,
  type AttendanceSheetReportDto,
  type AttendanceSheetRowDto,
  type AttendanceTimeOriginDto,
  type ExportAttendanceQuery,
  type LocalizedString,
} from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { ACTIVE_BRANCH_HEADER } from '../../../../platform/auth';
import { NotFoundError, ValidationError } from '../../../../shared/errors';
import { selectorBranches, type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { drainingWriter } from '../../../../shared/utils/draining-writer';
import { isHeadRequest } from '../../../../shared/utils/stream-rows';
import { addDays, cairoToday, dateOnlyIso, toDateOnly } from '../../shared/business-date';
import { employeeRepository, resolvePlacements } from '../../employee-management/employees';
import { AttendanceDayModel } from './day-record.model';
import { dayRecordService } from './day-record.service';
import { workingTimesEnabled } from './expectations';
import {
  csvRow,
  reportCells,
  reportHeaders,
  type ReportLocale,
  type ReportRow,
} from './attendance-report';
import { filterSheetRows } from './sheet-filter';
import { addUpPeriod } from './period-report';
import { sortSheetRows } from './sheet-order';


/**
 * U+FEFF, as a character at the head of the file.
 *
 * Excel on Windows opens a UTF-8 CSV as the system code page unless it finds this, and Arabic
 * read as Windows-1252 is the mojibake every Egyptian office has seen. It is written as a string
 * rather than as bytes because the response stream is already encoding UTF-8; the three bytes
 * EF BB BF are what reaches the client.
 */
const UTF8_BOM = '﻿';

/** The reader's language, from the auth context — the same one the screen rendered in. */
const localeOf = (ctx: AuthContext): ReportLocale => (ctx.locale === 'ar' ? 'ar' : 'en');

/** Every date from `from` to `to` inclusive, as date-only values. */
const datesBetween = (from: Date, to: Date): Date[] => {
  const out: Date[] = [];
  for (let d = toDateOnly(from); d.getTime() <= toDateOnly(to).getTime(); d = addDays(d, 1)) {
    out.push(d);
  }
  return out;
};

/**
 * ONE DATE OF THE SHEET, resolved, filtered, searched and ordered exactly as the screen does it.
 *
 * The status filter is applied here rather than in a query for the reason the whole file exists:
 * the status is resolved when somebody looks, so it is not a column anything can be filtered on
 * until after the resolution. `sheet()` does the identical three steps in the identical order, and
 * that duplication is deliberate — the alternative is an exported private helper whose two callers
 * would then be free to drift.
 */
const sheetRowsFor = async (
  date: Date,
  query: ExportAttendanceQuery,
  scope: ScopeSelector,
): Promise<AttendanceSheetRowDto[]> => {
  const { rows } = await dayRecordService.resolveSheetDay(
    {
      date,
      branchId: query.branchId,
      departmentId: query.departmentId,
      sectionId: query.sectionId,
      registered: query.registered,
      ...(query.search === undefined ? {} : { search: query.search }),
    },
    scope,
  );
  return sortSheetRows(filterSheetRows(rows, query), query.sortBy, query.sortDir);
};

const toReportRow = (row: AttendanceSheetRowDto): ReportRow => ({
  employeeCode: row.employeeCode,
  employeeName: row.employeeName,
  branch: row.employeeBranch,
  department: row.employeeDepartment,
  jobTitle: row.employeeJobTitle,
  date: row.date,
  status: statusByArrival(row),
  firstInAt: row.day?.firstInAt ?? row.provisionalDay?.firstInAt ?? null,
  lastOutAt: row.day?.lastOutAt ?? row.provisionalDay?.lastOutAt ?? null,
  arrivalBy: row.arrivalBy,
  departureBy: row.departureBy,
  figures: row.figures,
  arrivedLateMinutes: row.arrivedLateMinutes,
  completedShift: row.completedShift,
  approvedOvertimeMinutes: row.day?.approvedOvertimeMinutes ?? null,
  punchCount: row.punchCount,
  checkInCount: row.checkInCount,
  checkOutCount: row.checkOutCount,
  flags: row.day?.flags ?? [],
  comment: row.comment,
  frozen: row.day?.frozenAt != null,
  provisional: row.day === null,
});

/** How a period's time was recorded, read from that day's own scans. */
const scanBehind = (
  at: string | null,
  punches: AttendanceEmployeeDayDto['punches'],
): AttendanceTimeOriginDto | null =>
  at === null
    ? null
    : { source: punches.find((punch) => punch.at === at)?.source ?? 'manual', area: null };

/**
 * ONE EMPLOYEE'S PERIOD — one row per calendar date, which is what the employee page shows.
 *
 * It is a different resolution rather than the sheet narrowed to one person, because the two
 * questions are different shapes: the sheet is one date across many people, this is one person
 * across many dates. `employeePeriodScoped` is the same function the employee page calls, so the
 * file and the page agree line for line, and it already enforces that an `own` grant cannot ask
 * about somebody else.
 */
const employeeRowsFor = async (
  employeeId: string,
  query: ExportAttendanceQuery,
  scope: ScopeSelector,
): Promise<ReportRow[]> => {
  const employee = await employeeRepository.findById(employeeId);
  if (employee === null) throw new NotFoundError('no such employee');
  const placements = await resolvePlacements([employee]);
  const placed = placements.for(employee);
  const identity: {
    code: string;
    name: string;
    branch: LocalizedString | null;
    department: LocalizedString | null;
    jobTitle: LocalizedString | null;
  } = {
    code: employee.code,
    name: employee.personal.fullNameAr,
    branch: placed.branch?.name ?? null,
    department: placed.department?.name ?? null,
    jobTitle: placed.jobTitle?.name ?? null,
  };

  const days = await dayRecordService.employeePeriodScoped(
    employeeId,
    query.from,
    query.to,
    scope,
  );
  const wanted = query.status ?? [];
  const kept = wanted.length === 0 ? days : days.filter((day) => wanted.includes(statusByArrival(day)));
  return kept.map((day) => ({
    employeeCode: identity.code,
    employeeName: identity.name,
    branch: identity.branch,
    department: identity.department,
    jobTitle: identity.jobTitle,
    date: day.date,
    status: statusByArrival(day),
    firstInAt: day.firstInAt,
    lastOutAt: day.lastOutAt,
    arrivalBy: scanBehind(day.firstInAt, day.punches),
    departureBy: scanBehind(day.lastOutAt, day.punches),
    figures: day.figures,
    arrivedLateMinutes: day.arrivedLateMinutes,
    completedShift: day.completedShift,
    approvedOvertimeMinutes: day.approvedOvertimeMinutes,
    punchCount: day.punches.length,
    checkInCount: day.checkInCount,
    checkOutCount: day.checkOutCount,
    flags: day.flags,
    comment: day.comment,
    frozen: day.frozen,
    provisional: day.provisional,
  }));
};

/** The command bar's branch, when it is the one branch this scope covers. */
const narrowedBranchOf = (ctx: AuthContext, scope: ScopeSelector): string | null => {
  const covered = selectorBranches(scope);
  const chosen = ctx.activeBranchId ?? null;
  return chosen !== null && covered.length === 1 && covered[0] === chosen ? chosen : null;
};

const auditExport = (
  query: ExportAttendanceQuery,
  format: 'csv' | 'pdf',
  rowCount: number,
  completed: boolean,
): Promise<unknown> =>
  auditService.record({
    entityRef: { moduleId: 'hr', entityType: 'attendanceDay', entityId: 'export' },
    action: 'export',
    changes: [
      { field: 'format', old: null, new: format },
      { field: 'rowCount', old: null, new: rowCount },
      { field: 'completed', old: null, new: completed },
      { field: 'from', old: null, new: dateOnlyIso(toDateOnly(query.from)) },
      { field: 'to', old: null, new: dateOnlyIso(toDateOnly(query.to)) },
      { field: 'filter', old: null, new: JSON.stringify(query) },
    ],
  });

/**
 * The rows of the PDF report, which the browser lays out and prints. The same lines as the CSV of
 * the same question, and audited like it: the data leaves the system either way.
 */
export const attendanceSheetReport = async (
  ctx: AuthContext,
  query: ExportAttendanceQuery,
  scope: ScopeSelector,
): Promise<AttendanceSheetReportDto> => {
  if (
    query.employeeId !== undefined ||
    toDateOnly(query.from).getTime() !== toDateOnly(query.to).getTime()
  ) {
    throw new ValidationError([
      { field: 'to', code: 'invalid', message: 'the sheet report holds one date of the sheet' },
    ]);
  }
  const rows = await sheetRowsFor(toDateOnly(query.from), query, scope);
  await auditExport(query, 'pdf', rows.length, true);
  return { rows, narrowedTo: narrowedBranchOf(ctx, scope) };
};

/** One employee's period for their PDF report, audited like the CSV of it. */
export const attendanceEmployeeReport = async (
  query: ExportAttendanceQuery,
  scope: ScopeSelector,
): Promise<AttendanceEmployeeReportDto> => {
  const { employeeId, from, to } = query;
  if (employeeId === undefined) {
    throw new ValidationError([
      { field: 'employeeId', code: 'required', message: 'this report is of one employee' },
    ]);
  }
  const [days, summary] = await Promise.all([
    dayRecordService.employeePeriodScoped(employeeId, from, to, scope),
    dayRecordService.employeeSummary({ employeeId, from, to }, scope),
  ]);
  await auditExport(query, 'pdf', days.length, true);
  return { days, summary };
};

/**
 * A week or a month of a branch or a section, a line to each person. It reads the sheet date by date, as
 * the CSV of the same period does, so the two hold the same people and the same days.
 */
export const attendancePeriodReport = async (
  ctx: AuthContext,
  query: ExportAttendanceQuery,
  scope: ScopeSelector,
): Promise<AttendancePeriodReportDto> => {
  if (query.employeeId !== undefined) {
    throw new ValidationError([
      { field: 'employeeId', code: 'invalid', message: 'this report is of a branch or a section' },
    ]);
  }
  const period = addUpPeriod(dateOnlyIso(cairoToday()));
  for (const date of datesBetween(query.from, query.to)) {
    period.add(await sheetRowsFor(date, query, scope));
  }
  const employees = period.lines();
  await auditExport(query, 'pdf', employees.length, true);
  return { employees, narrowedTo: narrowedBranchOf(ctx, scope) };
};

/**
 * Does the file carry the columns that measure a day against its hours? While working times are off
 * only a day payroll has closed still has such a figure, and an empty «التأخير» column would read as
 * «nobody was late». Asked once, before the header row.
 */
const measuresHours = async (from: Date, to: Date): Promise<boolean> =>
  (await workingTimesEnabled()) ||
  (await AttendanceDayModel.exists({
    workDate: { $gte: from, $lte: to },
    frozenAt: { $ne: null },
    isDeleted: false,
  })) !== null;

export const streamAttendanceExport = async (
  res: Response,
  ctx: AuthContext,
  query: ExportAttendanceQuery,
  scope: ScopeSelector,
): Promise<void> => {
  const locale = localeOf(ctx);
  const from = toDateOnly(query.from);
  const to = toDateOnly(query.to);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  // The client names the saved file (it knows the branch the reader had picked); this is the
  // fallback for anything that reads the header instead, and it names the DATES rather than the
  // moment of export — a file called `attendance-export-1763...csv` tells nobody anything.
  const span =
    from.getTime() === to.getTime() ? dateOnlyIso(from) : `${dateOnlyIso(from)}_${dateOnlyIso(to)}`;
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${span}.csv"`);
  res.setHeader('Cache-Control', 'private, no-store');
  // The branch chosen in the command bar, said back only when it is the one branch this scope
  // covers: the client names the file after it. It cannot work this out itself, because a choice
  // outside the reach of THIS key is ignored, and the client knows only the reach of all its keys.
  const chosen = narrowedBranchOf(ctx, scope);
  if (chosen !== null) res.setHeader(ACTIVE_BRANCH_HEADER, chosen);

  if (isHeadRequest(res)) {
    res.end();
    return;
  }

  const write = drainingWriter(res);
  const measured = await measuresHours(from, to);
  let rowCount = 0;
  let completed = false;
  let failure: unknown;

  try {
    if (await write(UTF8_BOM + csvRow(reportHeaders(locale, measured)))) {
      if (query.employeeId !== undefined) {
        // ONE EMPLOYEE, the whole period in one resolution: it is one person's days, so there is
        // no per-date loop to keep memory down and the period cap is the only bound needed.
        const rows = await employeeRowsFor(query.employeeId, query, scope);
        for (const row of rows) {
          if (!(await write(csvRow(reportCells(row, locale, measured))))) break;
          rowCount += 1;
        }
        completed = rowCount === rows.length;
      } else {
        // THE SHEET, one date at a time. Resolving the whole range first would hold every
        // employee of every date in memory at once; this holds one branch-day.
        completed = true;
        for (const date of datesBetween(from, to)) {
          const rows = (await sheetRowsFor(date, query, scope)).map(toReportRow);
          for (const row of rows) {
            if (!(await write(csvRow(reportCells(row, locale, measured))))) {
              completed = false;
              break;
            }
            rowCount += 1;
          }
          if (!completed) break;
        }
      }
    }
  } catch (error) {
    // Kept rather than rethrown here: the audit row below is the record that somebody asked for
    // this file, and it is owed whether the read succeeded. Rethrown after it is written.
    failure = error;
  }
  if (failure === undefined) res.end();

  await auditExport(query, 'csv', rowCount, completed);
  if (failure !== undefined) throw failure;
};
