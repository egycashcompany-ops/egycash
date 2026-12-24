// One person's record as a PDF: whose it is, its days, and a line for each.
import { describe, expect, it } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import { buildEmployeeReportHtml } from './employee-report-print';
import type { EmployeeDay } from './views/view-types';

const day = (over: Partial<EmployeeDay>): EmployeeDay => ({
  date: '2026-12-22',
  status: 'present',
  inAt: 535,
  outAt: 1020,
  expected: null,
  worked: 485,
  lateMinutes: 0,
  completedShift: false,
  earlyLeave: 0,
  shortfall: 0,
  overtime: 0,
  tags: [],
  ...over,
});
const report = (days: EmployeeDay[]): string =>
  buildEmployeeReportHtml(
    {
      fileName: 'attendance-2026-12-22_2026-12-23-0990100',
      name: '<b>منى</b>',
      about: ['0990100', 'Treasurer'],
      period: { from: '2026-12-22', to: '2026-12-23' },
      kpis: {
        daysPresent: 2,
        daysExpected: 2,
        lateDays: 1,
        lateDoneDays: 0,
        lateMinutesTotal: 68,
        absentDays: 0,
        incompleteDays: 1,
        shortfallTotal: 0,
        avgWorked: 485,
      },
      days,
      today: '2026-12-24',
    },
    {
      locale: 'en',
      t: (key, params) => translate('en', `attendanceView.${key}`, params),
      status: (s) => translate('en', `attendanceView.status.${s}`),
    },
  );

describe('the PDF of one person’s attendance', () => {
  it('says whose it is, for which days, and the name to save it under', () => {
    const html = report([day({})]);
    expect(html).toContain('<h1>&lt;b&gt;منى&lt;/b&gt;</h1>');
    expect(html).toContain('from 22 December 2026 to 23 December 2026');
    expect(html).toContain('<title>attendance-2026-12-22_2026-12-23-0990100</title>');
    expect(html).not.toContain('<script');
  });

  it('has a line for each day, and says which end of one is missing', () => {
    const open = day({ date: '2026-12-23', status: 'incomplete', outAt: null, worked: null });
    const html = report([day({}), open]);
    expect(html.match(/class="name"/g)).toHaveLength(2);
    expect(html).toContain('No check-out');
    expect(html).not.toContain('Checked in only');
  });
});
