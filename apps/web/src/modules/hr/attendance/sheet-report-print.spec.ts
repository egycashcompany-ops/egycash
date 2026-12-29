// The PDF report of the daily sheet: it says what it was filtered by, adds up its own rows, and
// carries the company's logo and no script (the tab it opens in would not run one).
import { describe, expect, it } from 'vitest';
import { NO_FIGURES, type AttendanceSheetRowDto } from '@ecms/contracts';
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { translate } from '../../../platform/localization/i18n';
import { buildSheetReportHtml, type SheetReportWords } from './sheet-report-print';

const DATE = '2026-12-22';
const words: SheetReportWords = {
  locale: 'en',
  t: (key, params) => translate('en', `attendanceView.${key}`, params),
  status: (s) => translate('en', `attendanceView.status.${s}`),
  mark: (key) => translate('en', key),
};
const row = (over: Partial<AttendanceSheetRowDto>): AttendanceSheetRowDto => ({
  employeeId: 'e-1',
  employeeCode: '0990100',
  employeeName: 'منى نبيل',
  employeePhotoFileId: null,
  employeeDepartment: { ar: 'الخزينة', en: 'Treasury' },
  employeeBranch: { ar: 'المهندسين', en: 'Mohandessin' },
  employeeJobTitle: null,
  branchId: 'b-1',
  date: DATE,
  status: 'absent',
  comment: null,
  expectedStartAt: `${DATE}T07:00:00.000Z`,
  expectedEndAt: `${DATE}T15:00:00.000Z`,
  day: null,
  provisionalDay: null,
  figures: { ...NO_FIGURES, requiredMinutes: 480 },
  arrivedLateMinutes: null,
  completedShift: false,
  arrivalBy: null,
  departureBy: null,
  punchCount: 0,
  checkInCount: 0,
  checkOutCount: 0,
  ...over,
});
const lateRow = row({
  employeeCode: '0990200',
  employeeName: '<b>سارة</b>',
  status: 'late',
  provisionalDay: { firstInAt: `${DATE}T08:08:00.000Z`, lastOutAt: `${DATE}T15:00:00.000Z` },
  figures: {
    workedMinutes: 412,
    lateMinutes: 68,
    shortfallMinutes: 68,
    earlyLeaveMinutes: 0,
    overtimeMinutes: 0,
    requiredMinutes: 480,
  },
});
const report = (rows: AttendanceSheetRowDto[], only: string | null = null): string =>
  buildSheetReportHtml(
    {
      fileName: `attendance-${DATE}`,
      date: DATE,
      live: false,
      narrowed: ['Mohandessin', 'All sections'],
      only,
      rows,
    },
    words,
  );
/** «Late 1»: a figure's name and value, as the head of the report prints them. */
const totals = (html: string): string[] =>
  [...html.matchAll(/<span>([^<]*)<\/span><b>([^<]*)<\/b>/g)].map(
    (m) => `${m[1] ?? ''} ${m[2] ?? ''}`,
  );

describe('the PDF report of the daily sheet', () => {
  it('carries the logo, the day, the filters and a name to save it under', () => {
    const html = report([row({})]);
    expect(html).toContain(EGYCASH_LOGO);
    expect(html).toContain('22 December 2026');
    expect(html).toContain('<p>Mohandessin · All sections</p>');
    expect(html).toContain(`<title>attendance-${DATE}</title>`);
    expect(html).not.toContain('<script');
  });

  it('tells the day from the rows it prints, and does not count leave among its figures', () => {
    const html = report([row({}), lateRow, row({ status: 'onLeave' })]);
    expect(html).toContain('<b>1</b><span>of 3 came to work</span>');
    expect(totals(html)).toEqual(['On time 0', 'Late 1', 'Absent 1']);
  });

  it('counts somebody late who never checked out as both', () => {
    const open = row({ status: 'checkedIn', arrivedLateMinutes: 68 });
    expect(totals(report([open]))).toEqual(['On time 0', 'Late 1', 'Absent 0', 'No check-out 1']);
  });

  it('names the people it was narrowed to, instead of telling the whole day', () => {
    const html = report([lateRow], 'Late');
    expect(html).toContain('<b>1</b><span>Late</span>');
    expect(totals(html)).toEqual([]);
  });

  it('leaves the browser no margin to write its own date and file name in', () => {
    expect(report([row({})])).toMatch(/@page \{ size: A4 landscape; margin: 0; \}/);
  });

  it('says how late, against the hours due, and escapes what people typed', () => {
    const html = report([lateRow]);
    expect(html).toContain('<small>1:08 late</small>');
    expect(html).toContain('&lt;b&gt;سارة');
  });

  it('prints what was written of an «أخرى» day, escaped', () => {
    const html = report([row({ status: 'other', comment: '<i>تدريب</i>' })]);
    expect(html).toContain('&lt;i&gt;تدريب');
    expect(html).not.toContain('<i>تدريب');
  });

  it('is still a page when the filters leave nobody', () => {
    expect(report([])).toContain('class="empty"');
  });
});
