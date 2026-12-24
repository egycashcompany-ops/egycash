// The daily sheet as a PDF: the day in a few figures, then every line its filters leave. The browser lays
// it out and its print dialog saves it, as with the rest of the company's papers
// (`shared/lib/print-window.ts`); no script goes in the document.
import {
  arrivedLate,
  type AttendanceSheetRowDto,
  type AttendanceTimeOriginDto,
  type Locale,
} from '@ecms/contracts';
import { formatDate, withLatinFigures } from '../../../shared/lib/format';
import { cell, composePaper, esc, figures } from './report-paper';
import {
  bucketName,
  cameIn,
  isIn,
  MEASURED,
  SHEET_BUCKETS,
  type SheetBucket,
} from './sheet-buckets';
import { shiftDone, stateWord } from './views/stamps';
import { clock, num, shortDuration, timeSpan } from './views/view-format';
import type { ViewLabels } from './views/view-labels';
import { cairoToday, toSheetRow } from './view-model';

export interface SheetReport {
  fileName: string;
  date: string;
  /** Where and how the reader narrowed it, in the words of the screen. */
  narrowed: readonly string[];
  /** The people it was narrowed to, by name («المتأخرون»); `null` when it is of the whole day. */
  only: string | null;
  rows: readonly AttendanceSheetRowDto[];
  live: boolean;
}

export interface SheetReportWords extends Omit<ViewLabels, 'locale'> {
  locale: Locale;
  /** The marks on a row («بصمة يدوية»), by their own keys. */
  mark: (key: string) => string;
}

/** The screen's light colours, which paper always is. */
const COLORS: Partial<Record<SheetBucket, string>> = {
  onTime: '#12805c',
  late: '#e2711d',
  lateDone: '#7a55d1',
  absent: '#c62f45',
  notYetIn: '#767da3',
  noCheckOut: '#2f72bd',
  earlyLeaveCol: '#a37a08',
};
/** What the day is told by, in this order. */
const TOLD: readonly SheetBucket[] = [
  'onTime',
  'late',
  'lateDone',
  'absent',
  'notYetIn',
  'noCheckOut',
  'earlyLeaveCol',
];
/** Those that never hold the same person, so their shares can stand in one bar. */
const SHARED: readonly SheetBucket[] = ['onTime', 'late', 'lateDone', 'absent'];

/** Told even at zero: «nobody is absent» is an answer. */
const ALWAYS: readonly SheetBucket[] = ['onTime', 'late', 'absent'];

const summaryOf = (doc: SheetReport, t: ViewLabels['t'], measured: boolean): string => {
  const big = (count: number, label: string): string =>
    `<div class="big"><b>${esc(num(count))}</b><span>${esc(label)}</span></div>`;
  const everybody = doc.rows.length;
  if (doc.only !== null) return big(everybody, doc.only);
  const counts = Object.fromEntries(
    SHEET_BUCKETS.map((key) => [key, doc.rows.filter((row) => isIn(key, row, doc.live)).length]),
  ) as Record<SheetBucket, number>;
  const share = SHARED.filter((key) => counts[key] > 0).map(
    (key) =>
      `<i style="width:${((counts[key] / everybody) * 100).toFixed(2)}%;background:${COLORS[key] ?? ''}"></i>`,
  );
  const told = TOLD.filter(
    (key) => counts[key] > 0 || (ALWAYS.includes(key) && (measured || !MEASURED.includes(key))),
  );
  return `${big(cameIn(counts), t('cameIn', { total: num(everybody) }))}<div class="rest"><div class="share">${share.join('')}</div>${figures(
    told.map((key) => ({
      label: t(bucketName(key, measured)),
      value: num(counts[key]),
      color: COLORS[key] ?? '',
    })),
  )}</div>`;
};

const compose = (doc: SheetReport, w: SheetReportWords): string => {
  const { t, locale } = w;
  const words: ViewLabels = { ...w, locale: locale === 'en' ? 'en' : 'ar' };
  const time = shortDuration;
  const by = (origin: AttendanceTimeOriginDto | null | undefined): string =>
    origin == null ? '' : [t(`source.${origin.source}`), origin.area].filter(Boolean).join(' - ');
  // As in the CSV: what sets a day against hours is written only where somebody had hours.
  const measured = doc.rows.some((row) => row.expectedStartAt !== null || arrivedLate(row));
  const extra = doc.rows.some(
    (row) => (row.figures.overtimeMinutes ?? 0) + (row.day?.approvedOvertimeMinutes ?? 0) > 0,
  );
  const rows = doc.rows.map((row, i) => {
    const r = toSheetRow(row, { today: cairoToday(), locale, label: w.mark });
    const late = r.lateMinutes ?? 0;
    const early =
      r.status === 'earlyLeave' || r.status === 'lateAndEarly' ? (r.earlyLeaveMinutes ?? 0) : 0;
    const done = shiftDone(r, w);
    const short = done === null ? (r.shortfallMinutes ?? 0) : 0;
    return `<tr>${[
      cell(num(i + 1)),
      cell(r.name, r.code, 'name'),
      cell(r.branch ?? '—', r.department ?? ''),
      measured ? cell(r.expected === null ? '—' : timeSpan(r.expected.start, r.expected.end)) : '',
      cell(
        clock(r.inAt),
        [late > 0 && t('lateBy', { time: time(late) }), by(r.inBy)].filter(Boolean).join(' · '),
        late > 0 ? 'warn' : '',
      ),
      cell(
        clock(r.outAt),
        [early > 0 && t('earlyBy', { time: time(early) }), by(r.outBy)].filter(Boolean).join(' · '),
        early > 0 ? 'warn' : '',
      ),
      cell(
        r.worked === null ? '—' : time(r.worked),
        short > 0 ? t('shortBy', { time: time(short) }) : '',
        short > 0 ? 'warn' : '',
      ),
      measured || extra
        ? cell(
            r.overtimeDerived > 0 ? time(r.overtimeDerived) : '—',
            r.overtimeApproved > 0 ? t('overApproved', { time: time(r.overtimeApproved) }) : '',
          )
        : '',
      cell(
        done === null ? stateWord(r.status, words, doc.live) : t('lateDoneOne'),
        [done, ...r.tags].filter(Boolean).join(' · '),
        r.status === 'absent' ? 'bad' : '',
      ),
    ].join('')}</tr>`;
  });
  const day = formatDate(`${doc.date}T00:00:00.000Z`, locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return composePaper(
    {
      fileName: doc.fileName,
      title: t('reportTitle'),
      about: [day, ...doc.narrowed],
      summary: summaryOf(doc, t, measured),
      head: [
        '#',
        t('employee'),
        t('branch'),
        ...(measured ? [t('expected')] : []),
        t('arrived'),
        t('left'),
        t('hoursWorked'),
        ...(measured || extra ? [t('overtime')] : []),
        t('status'),
      ],
      rows,
      wide: true,
    },
    words,
  );
};

/** A file is in Latin figures for everyone, whoever makes it. */
export const buildSheetReportHtml = (doc: SheetReport, words: SheetReportWords): string =>
  withLatinFigures(() => compose(doc, words));
