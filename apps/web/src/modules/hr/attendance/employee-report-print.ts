// One person's attendance as a PDF: who, which days, the few figures those days come to, then a line for
// each day. On the same paper as the daily sheet's report.
import { withLatinFigures } from '../../../shared/lib/format';
import { cell, composePaper, figures, lateNote, ofWorkingDays, periodText } from './report-paper';
import { shiftDone, stateWord } from './views/stamps';
import { clock, dayLabel, num, shortDuration } from './views/view-format';
import type { QuickViewKpis } from './views/EmployeeQuickView';
import type { EmployeeDay } from './views/view-types';
import type { ViewLabels } from './views/view-labels';

export interface EmployeeReport {
  fileName: string;
  name: string;
  /** The code, the job, the department and the branch, those there are. */
  about: readonly string[];
  period: { from: string; to: string };
  kpis: QuickViewKpis;
  /** Oldest first, as a record is read. */
  days: readonly EmployeeDay[];
  /** The one day that is not over yet, when it is among them. */
  today: string;
}

const compose = (doc: EmployeeReport, words: ViewLabels): string => {
  const { t, locale } = words;
  const time = shortDuration;
  const k = doc.kpis;
  // What sets a day against hours is written only where somebody had hours.
  const measured =
    k.lateDays > 0 ||
    k.shortfallTotal > 0 ||
    doc.days.some((d) => d.expected !== null || (d.overtime ?? 0) > 0);
  return composePaper(
    {
      fileName: doc.fileName,
      title: doc.name,
      about: [`${t('attendanceRecord')} ${periodText(doc.period, words)}`, ...doc.about],
      summary: figures([
        {
          label: t('daysPresent'),
          value: num(k.daysPresent),
          note: ofWorkingDays(k.daysExpected, t),
        },
        ...(measured
          ? [
              {
                label: t('lateDays'),
                value: num(k.lateDays),
                ...(k.lateDays > 0 ? { note: lateNote(k, words) } : {}),
              },
            ]
          : []),
        { label: t('absentDays'), value: num(k.absentDays) },
        { label: t('missingScanDays'), value: num(k.incompleteDays) },
        { label: t('hoursPerDay'), value: k.avgWorked === null ? '—' : time(k.avgWorked) },
        ...(measured ? [{ label: t('missingHours'), value: time(k.shortfallTotal) }] : []),
      ]),
      head: [
        t('day'),
        t('arrived'),
        t('left'),
        t('hoursWorked'),
        ...(measured ? [t('balance')] : []),
        t('status'),
      ],
      rows: doc.days.map((d) => {
        const late = d.lateMinutes ?? 0;
        const early =
          d.status === 'earlyLeave' || d.status === 'lateAndEarly' ? (d.earlyLeave ?? 0) : 0;
        const done = shiftDone(d, words);
        const short = done === null ? (d.shortfall ?? 0) : 0;
        const over = d.overtime ?? 0;
        return `<tr>${[
          cell(dayLabel(d.date, locale), '', 'name'),
          cell(clock(d.inAt), late > 0 ? t('lateBy', { time: time(late) }) : '', 'warn'),
          cell(clock(d.outAt), early > 0 ? t('earlyBy', { time: time(early) }) : '', 'warn'),
          cell(d.worked === null ? '—' : time(d.worked)),
          !measured
            ? ''
            : cell(
                d.worked === null || (short === 0 && over === 0)
                  ? '—'
                  : short > 0
                    ? t('shortBy', { time: time(short) })
                    : t('overBy', { time: time(over) }),
              ),
          cell(
            done === null ? stateWord(d.status, words, d.date === doc.today) : t('lateDoneOne'),
            [done, ...d.tags].filter(Boolean).join(' · '),
            d.status === 'absent' ? 'bad' : d.inAt === null && d.outAt === null ? 'quiet' : '',
          ),
        ].join('')}</tr>`;
      }),
      wide: false,
    },
    words,
  );
};

/** A file is in Latin figures for everyone, whoever makes it. */
export const buildEmployeeReportHtml = (doc: EmployeeReport, words: ViewLabels): string =>
  withLatinFigures(() => compose(doc, words));
