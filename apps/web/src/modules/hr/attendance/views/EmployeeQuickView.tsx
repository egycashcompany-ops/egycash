// The pop-up behind a line of the daily list. It answers two questions in order: what about this day,
// with the buttons that settle it, and is it a habit, from the person's record over the days chosen: how
// many days they came, were late and were absent, then a line for each day that says how it went. The
// hours of every day are in the PDF and the CSV at its foot, and in the profile.
import type { CSSProperties, ReactNode } from 'react';
import { useT } from '../../../../platform/localization/useT';
import {
  ChevronEndIcon,
  ChevronStartIcon,
  DownloadIcon,
  PinIcon,
} from '../../../../shared/ui/icons';
import { Button } from '../../../../shared/ui';
import { Input } from '../../../../shared/ui/form';
import { SheetWindow } from './SheetWindow';
import { dayVerdict } from './day-verdict';
import { shiftDone } from './stamps';
import { PersonAvatar, type Tone } from './view-parts';
import { STATUS_LIGHT } from './status-light';
import { ofWorkingDays } from '../report-paper';
import { clock, dayLabel, num, timeSpan } from './view-format';
import { useViewLabels } from './view-labels';
import { Arrived, Hours, Left } from './day-facts';
import type { EmployeeDay, SheetRow, ViewStatus } from './view-types';

export interface QuickViewKpis {
  daysPresent: number;
  daysExpected: number;
  lateDays: number;
  lateDoneDays: number;
  lateMinutesTotal: number;
  absentDays: number;
  incompleteDays: number;
  shortfallTotal: number;
  avgWorked: number | null;
}

export interface EmployeeQuickViewProps {
  row: SheetRow;
  /** The list's day, already written out. */
  dayTitle: string;
  live: boolean;
  position: {
    index: number;
    total: number;
    onPrev: (() => void) | null;
    onNext: (() => void) | null;
  };
  /** The days of the record: a ready choice, or any two dates. */
  period: {
    /** The ready choice in force; empty when the dates were picked. */
    value: string;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
    from: string;
    to: string;
    /** The last day there can be. */
    max: string;
    onDates: (next: { from?: string; to?: string }) => void;
  };
  kpis: QuickViewKpis | null;
  /** Newest first. */
  days: EmployeeDay[];
  loading?: boolean;
  /** Working times are in force (`useWorkingTimesInForce`). */
  workingTimes: boolean;
  /** Absent for a reader who may not export. */
  onExport?: (format: 'pdf' | 'csv') => void;
  exporting?: boolean;
  exportError?: string | null;
  onOpenProfile: () => void;
  onClose: () => void;
}

/** Days nobody owed work: written quietly, so the working days stand out. */
const QUIET: readonly ViewStatus[] = [
  'dayOff',
  'holiday',
  'substituteDay',
  'other',
  'noRecord',
  'noSchedule',
  'notYetIn',
];

export const EmployeeQuickView = (p: EmployeeQuickViewProps): JSX.Element => {
  const words = useViewLabels();
  const { t } = words;
  const tt = useT();
  const { onClose, row: r } = p;
  const k = p.kpis;
  const ownDates = p.period.value === '';
  const completed = shiftDone(r, words);
  const today = dayVerdict(
    {
      status: r.status,
      lateMinutes: r.lateMinutes,
      completedShift: r.completedShift,
      earlyLeave: r.earlyLeaveMinutes,
      shortfall: r.shortfallMinutes,
      expected: r.expected,
    },
    words,
    p.live,
  );
  return (
    <SheetWindow
      title={r.name}
      about={
        <>
          <bdi>{r.code}</bdi>
          {[r.jobTitle, r.department, r.branch].filter(Boolean).map((part) => ` · ${part ?? ''}`)}
        </>
      }
      face={<PersonAvatar name={r.name} photoUrl={r.photoUrl} size="lg" />}
      onClose={onClose}
      footer={
        <>
          {p.position.total > 1 && (
            <div className="dsq-walk">
              <Step label={t('prevPerson')} onClick={p.position.onPrev}>
                <ChevronStartIcon className="h-5 w-5 rtl:-scale-x-100" />
              </Step>
              <span>
                {t('position', { i: num(p.position.index + 1), n: num(p.position.total) })}
              </span>
              <Step label={t('nextPerson')} onClick={p.position.onNext}>
                <ChevronEndIcon className="h-5 w-5 rtl:-scale-x-100" />
              </Step>
            </div>
          )}
          {p.onExport !== undefined && (
            <div className="dsq-save" aria-busy={p.exporting}>
              {(['pdf', 'csv'] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  disabled={p.exporting === true || k === null}
                  onClick={() => p.onExport?.(format)}
                >
                  <DownloadIcon />
                  {t(format === 'pdf' ? 'exportPdf' : 'exportCsv')}
                </button>
              ))}
            </div>
          )}
        </>
      }
    >
      <section>
        <div className="dsq-line">
          <h3>
            {p.dayTitle}
            {r.expected !== null && (
              <small>{t('dueHours', { hours: timeSpan(r.expected.start, r.expected.end) })}</small>
            )}
          </h3>
          <strong
            style={{ '--lamp': STATUS_LIGHT[today.colour] } as CSSProperties}
            className="dsq-state"
          >
            {today.text}
          </strong>
        </div>
        {/* Only what the day has: a row of dashes says nothing about somebody who never came. */}
        {(r.inAt !== null || r.outAt !== null) && (
          <div className="dsq-facts">
            <div>
              <span>{t('arrived')}</span>
              <Arrived row={r} />
            </div>
            <div>
              <span>{t('left')}</span>
              <Left row={r} live={p.live} />
            </div>
            {(r.worked ?? r.soFar) !== null && (
              <div>
                <span>{t(p.live ? 'hoursSoFar' : 'hoursWorked')}</span>
                <Hours row={r} />
              </div>
            )}
          </div>
        )}
        {completed !== null && <p className="dsq-due">{completed}</p>}
        {r.tags.length > 0 && <p className="dsq-due">{r.tags.join(' · ')}</p>}
        {/* A button here opens its own dialog, so this one makes way for it. */}
        <div className="dsq-do" onClick={onClose}>
          {r.needs}
          {r.actions}
          <Button size="sm" variant="secondary" onClick={p.onOpenProfile}>
            {t('openProfile')}
          </Button>
        </div>
      </section>

      <section>
        <div className="dsq-line">
          <h3>{t('attendanceRecord')}</h3>
          <div className="ds-seg" role="group" aria-label={t('attendanceRecord')}>
            {p.period.options.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={o.value === p.period.value}
                onClick={() => p.period.onChange(o.value)}
              >
                {o.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={ownDates}
              onClick={() => p.period.onDates({ from: p.period.from })}
            >
              {t('otherDates')}
            </button>
          </div>
        </div>
        {p.exportError != null && (
          <p role="alert" className="dsq-error">
            {p.exportError}
          </p>
        )}
        {ownDates && (
          <DatesBetween
            from={p.period.from}
            to={p.period.to}
            max={p.period.max}
            onDates={p.period.onDates}
          />
        )}
        <div className="dsq-sums">
          <Sum
            label={t('daysPresent')}
            value={k && num(k.daysPresent)}
            note={k && ofWorkingDays(k.daysExpected, t)}
          />
          {/* Working times off, a standing zero nobody measured. */}
          {(p.workingTimes || (k !== null && k.lateDays > 0)) && (
            <Sum
              label={t('lateDays')}
              value={k && num(k.lateDays)}
              note={
                k !== null && k.lateDoneDays > 0
                  ? t('lateDoneOf', { n: num(k.lateDoneDays) })
                  : null
              }
              {...(k !== null && k.lateDays > 0 ? { tone: 'warn' as const } : {})}
            />
          )}
          <Sum
            label={t('absentDays')}
            value={k && num(k.absentDays)}
            {...(k !== null && k.absentDays > 0 ? { tone: 'bad' as const } : {})}
          />
          {k !== null && k.incompleteDays > 0 && (
            <Sum label={t('noCheckOut')} value={num(k.incompleteDays)} tone="warn" />
          )}
        </div>
        {p.days.length === 0 ? (
          <p className="ds-none">{p.loading === true ? tt('common.loading') : t('noDays')}</p>
        ) : (
          <table className="dsq-days">
            <thead>
              <tr>
                <th>{t('day')}</th>
                <th>{t('arrived')}</th>
                <th>{t('left')}</th>
                <th>{t('status')}</th>
              </tr>
            </thead>
            <tbody>
              {p.days.map((d) => (
                <DayLine key={d.date} day={d} live={p.live && d.date === p.period.max} />
              ))}
            </tbody>
          </table>
        )}
      </section>
    </SheetWindow>
  );
};

const DayLine = ({ day: d, live }: { day: EmployeeDay; live: boolean }): JSX.Element => {
  const words = useViewLabels();
  const said = dayVerdict(d, words, live);
  const completed = shiftDone(d, words);
  return (
    <tr data-quiet={QUIET.includes(d.status) && d.inAt === null}>
      <td>{dayLabel(d.date, words.locale)}</td>
      <td>
        {clock(d.inAt)}
        <OnMap day={d} role="arrival" />
      </td>
      <td>
        {clock(d.outAt)}
        <OnMap day={d} role="departure" />
      </td>
      <td>
        <span style={{ '--lamp': STATUS_LIGHT[said.colour] } as CSSProperties}>{said.text}</span>
        {completed !== null && <small>{completed}</small>}
        {/* What was written of it: «أخرى» alone does not say what the day was. */}
        {d.status === 'other' && d.tags.length > 0 && <small>{d.tags.join(' · ')}</small>}
      </td>
    </tr>
  );
};

/** Shows where a phone recorded the time. */
const OnMap = ({
  day,
  role,
}: {
  day: EmployeeDay;
  role: 'arrival' | 'departure';
}): JSX.Element | null => {
  const tt = useT();
  const place = day.scans?.find((scan) => scan.role === role)?.place;
  if (place?.onOpen === undefined) return null;
  const label = [place.area, tt('attendance.attempts.viewOnMap')].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      className="dsq-pin"
      aria-label={label}
      title={label}
      onClick={place.onOpen}
    >
      <PinIcon />
    </button>
  );
};

/** Two dates of the reader's own, shown only once they ask for them. */
export const DatesBetween = ({
  from,
  to,
  max,
  onDates,
}: {
  from: string;
  to: string;
  max: string;
  onDates: (next: { from?: string; to?: string }) => void;
}): JSX.Element => {
  const { t } = useViewLabels();
  return (
    <div className="dsq-when">
      {(['from', 'to'] as const).map((end) => (
        <label key={end}>
          <span>{t(end === 'from' ? 'periodFrom' : 'periodTo')}</span>
          <Input
            type="date"
            dir="ltr"
            value={end === 'from' ? from : to}
            max={max}
            onChange={(e) => {
              if (e.target.value !== '') onDates({ [end]: e.target.value });
            }}
          />
        </label>
      ))}
    </div>
  );
};

const Sum = ({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string | null;
  note?: string | false | null;
  tone?: Tone;
}): JSX.Element => (
  <div data-tone={tone}>
    <span>{label}</span>
    <b>{value ?? '—'}</b>
    {note && <small>{note}</small>}
  </div>
);

const Step = ({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: (() => void) | null;
  children: ReactNode;
}): JSX.Element => (
  <button
    type="button"
    className="dsq-x"
    aria-label={label}
    title={label}
    disabled={onClick === null}
    onClick={onClick ?? undefined}
  >
    {children}
  </button>
);
