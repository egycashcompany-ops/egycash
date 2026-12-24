// A week or a month of a branch or a section as a PDF: what it comes to, then a line for each person. On
// the same paper as the daily sheet's report.
import type { AttendancePeriodLineDto, Locale } from '@ecms/contracts';
import { localized, withLatinFigures } from '../../../shared/lib/format';
import { cell, composePaper, figures, lateNote, ofWorkingDays, periodText } from './report-paper';
import { num, shortDuration } from './views/view-format';
import type { ViewLabels } from './views/view-labels';

export interface PeriodReport {
  fileName: string;
  period: { from: string; to: string };
  /** The branches and the sections it is of. */
  narrowed: readonly string[];
  people: readonly AttendancePeriodLineDto[];
  /** Working times are in force. */
  workingTimes: boolean;
}

const compose = (doc: PeriodReport, words: ViewLabels): string => {
  const { t } = words;
  const locale: Locale = words.locale;
  const sum = (of: (line: AttendancePeriodLineDto) => number): number =>
    doc.people.reduce((total, line) => total + of(line), 0);
  const orDash = (n: number, text: string): string => (n === 0 ? '—' : text);
  // Off, what sets a day against hours is written only where a day still carries it.
  const measured =
    doc.workingTimes ||
    sum((p) => p.lateDays + p.shortfallMinutesTotal + p.overtimeMinutesTotal) > 0;
  const late = {
    lateMinutesTotal: sum((p) => p.lateMinutesTotal),
    lateDoneDays: sum((p) => p.lateDoneDays),
  };
  return composePaper(
    {
      fileName: doc.fileName,
      title: t('periodReportTitle'),
      about: [periodText(doc.period, words), ...doc.narrowed],
      summary: figures([
        { label: t('employees'), value: num(doc.people.length) },
        {
          label: t('daysPresent'),
          value: num(sum((p) => p.daysPresent)),
          note: ofWorkingDays(
            sum((p) => p.daysExpected),
            t,
          ),
        },
        ...(measured
          ? [
              {
                label: t('lateDays'),
                value: num(sum((p) => p.lateDays)),
                note: lateNote(late, words),
              },
            ]
          : []),
        { label: t('absentDays'), value: num(sum((p) => p.absentDays)) },
        { label: t('missingScanDays'), value: num(sum((p) => p.incompleteDays)) },
        { label: t('totalHours'), value: shortDuration(sum((p) => p.totalWorkedMinutes)) },
      ]),
      head: [
        '#',
        t('employee'),
        t('branch'),
        t('daysPresent'),
        ...(measured ? [t('lateDays')] : []),
        t('absentDays'),
        t('missingScanDays'),
        t('hoursWorked'),
        ...(measured ? [t('missingHours'), t('overtime')] : []),
      ],
      rows: doc.people.map(
        (p, i) =>
          `<tr>${[
            cell(num(i + 1)),
            cell(p.employeeName, p.employeeCode, 'name'),
            cell(
              p.employeeBranch === null ? '—' : localized(p.employeeBranch, locale),
              p.employeeDepartment === null ? '' : localized(p.employeeDepartment, locale),
            ),
            cell(num(p.daysPresent), ofWorkingDays(p.daysExpected, t)),
            measured ? cell(orDash(p.lateDays, num(p.lateDays)), lateNote(p, words), 'warn') : '',
            cell(orDash(p.absentDays, num(p.absentDays)), '', p.absentDays > 0 ? 'bad' : ''),
            cell(orDash(p.incompleteDays, num(p.incompleteDays))),
            cell(orDash(p.totalWorkedMinutes, shortDuration(p.totalWorkedMinutes))),
            ...(measured
              ? [
                  cell(orDash(p.shortfallMinutesTotal, shortDuration(p.shortfallMinutesTotal))),
                  cell(orDash(p.overtimeMinutesTotal, shortDuration(p.overtimeMinutesTotal))),
                ]
              : []),
          ].join('')}</tr>`,
      ),
      wide: true,
    },
    words,
  );
};

/** A file is in Latin figures for everyone, whoever makes it. */
export const buildPeriodReportHtml = (doc: PeriodReport, words: ViewLabels): string =>
  withLatinFigures(() => compose(doc, words));
