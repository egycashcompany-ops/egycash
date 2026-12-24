// A period of a branch as a PDF: what it is of, what it comes to, and a line for each person.
import { expect, it } from 'vitest';
import type { AttendancePeriodLineDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { buildPeriodReportHtml } from './period-report-print';

const line = (over: Partial<AttendancePeriodLineDto>): AttendancePeriodLineDto => ({
  employeeId: 'e-1',
  employeeCode: '0990100',
  employeeName: 'منى نبيل',
  employeeBranch: { ar: 'المهندسين', en: 'Mohandessin' },
  employeeDepartment: null,
  daysPresent: 4,
  daysExpected: 5,
  lateDays: 1,
  lateDoneDays: 0,
  lateMinutesTotal: 25,
  absentDays: 1,
  incompleteDays: 0,
  totalWorkedMinutes: 1920,
  shortfallMinutesTotal: 0,
  overtimeMinutesTotal: 0,
  ...over,
});

it('adds up the people it lists, and names the period and the place', () => {
  const html = buildPeriodReportHtml(
    {
      fileName: 'attendance-2026-12-01_2026-12-07',
      period: { from: '2026-12-01', to: '2026-12-07' },
      narrowed: ['Mohandessin', 'Vault'],
      people: [line({}), line({ employeeId: 'e-2', daysPresent: 5, lateDays: 0, absentDays: 0 })],
    },
    {
      locale: 'en',
      t: (key, params) => translate('en', `attendanceView.${key}`, params),
      status: (s) => translate('en', `attendanceView.status.${s}`),
    },
  );
  expect(html).toContain(
    '<p>from 1 December 2026 to 7 December 2026</p><p>Mohandessin · Vault</p>',
  );
  expect(html).toContain('<span>Days present</span><b>9</b><small>of 10 working days</small>');
  expect(html).toContain('<span>Absent days</span><b>1</b>');
  expect(html.match(/class="name"/g)).toHaveLength(2);
});
