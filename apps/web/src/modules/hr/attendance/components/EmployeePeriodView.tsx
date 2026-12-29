// One employee's attendance over a period — the SAME view wherever it is opened: the employee
// month page, the Attendance tab of a profile, and My Attendance.
//
// ONE COMPONENT RATHER THAN THREE COPIES. The three screens differ only in who the subject is and
// which endpoint answers for them (`/days` scoped, or `/days/me` which is own-scope by
// construction). Everything below that — which days are drawn, which figures are shown, which
// controls are offered — is the same question about the same rows, and three copies of it would
// drift apart by the second change. An employee looking at themselves therefore sees exactly what
// HR sees about them, minus the controls their keys do not open.
//
// EVERY FIGURE COMES FROM THE SERVER. The KPIs are computed over the whole period beside the rows
// they come from; this component does no arithmetic over a month and invents nothing. While they
// are still in flight it shows a loading state rather than a screen of zeros that a reader would
// believe.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  NO_FIGURES,
  type AttendanceEmployeeDayDto,
  type AttendanceEmployeeSummaryDto,
  type AttendanceSheetRowDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Button } from '../../../../shared/ui';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { formatBusinessDateTime, formatDate } from '../../../../shared/lib/format';
import { useWorkingTimesInForce } from '../api/attendance-queries';
import { DayDecisionDialog } from './DayDecisionDialog';
import { Input } from '../../../../shared/ui/form';
import {
  addDays,
  LAST_N_DAYS,
  MAX_PERIOD_DAYS,
  nextMonth,
  periodRange,
  previousMonth,
  rangeLabel,
  type PeriodKey,
  type PeriodRange,
} from './period';
import { cairoToday, datesBetween, toEmployeeDay } from '../view-model';
import { PunchPlaceDialog, type OpenedPunch } from '../mobile/components/PunchPlaceDialog';
import {
  EmployeeAttendanceView,
  Segmented,
  type EmployeeHeader,
  type EmployeeDaySort,
  type EmployeeDaysSort,
} from '../views';

export interface PeriodState extends PeriodRange {
  key: PeriodKey;
}

/** `November 2026`: a saved period, by the month it starts in. */
const monthLabel = (range: PeriodRange, locale: Locale): string =>
  formatDate(`${range.from}T00:00:00.000Z`, locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The three presets the owner asked for, plus the custom range the screens already had. */
const PERIOD_OPTIONS: PeriodKey[] = ['thisMonth', 'lastMonth', 'last30', 'custom'];

/**
 * THE ORDER OF THE DAILY RECORD, KEPT IN THE URL — `?sort=checkIn&dir=asc`.
 *
 * It is read here rather than threaded in from each of the three screens that render this view
 * (HR's month page, the profile tab, «حضوري») because all three would hold identical copies of it,
 * and a reader who learns the toggle on one expects it on the others. The default — newest first —
 * is left OUT of the address, so a link only carries a sort somebody actually chose.
 */
const DAY_SORTS: readonly EmployeeDaySort[] = ['date', 'checkIn', 'checkOut', 'worked'];

const useDaySort = (): {
  sort: EmployeeDaysSort;
  onSort: (by: EmployeeDaySort, dir: 'asc' | 'desc') => void;
} => {
  const [sp, setSp] = useSearchParams();
  const asked = sp.get('sort') ?? '';
  const by: EmployeeDaySort = (DAY_SORTS as readonly string[]).includes(asked)
    ? (asked as EmployeeDaySort)
    : 'date';
  // A date column with no explicit direction reads newest first; any other column reads ascending,
  // which is the natural reading order for a time and for a duration alike.
  const dir: 'asc' | 'desc' =
    sp.get('dir') === 'asc'
      ? 'asc'
      : sp.get('dir') === 'desc'
        ? 'desc'
        : by === 'date'
          ? 'desc'
          : 'asc';
  return {
    sort: { by, dir },
    onSort: (nextBy, nextDir) => {
      const next = new URLSearchParams(sp);
      const isDefault = nextBy === 'date' && nextDir === 'desc';
      if (isDefault) {
        next.delete('sort');
        next.delete('dir');
      } else {
        next.set('sort', nextBy);
        next.set('dir', nextDir);
      }
      // `replace`, like the filters: reordering a list is a view of this screen, not a place to go
      // Back to.
      setSp(next, { replace: true });
    },
  };
};

export const EmployeePeriodView = ({
  employeeId,
  header,
  rows,
  summary,
  loading,
  error,
  period,
  onPeriodChange,
  onExport,
  canDecide = false,
  compactHeader = false,
  savedPeriods,
}: {
  employeeId: string;
  header: Omit<EmployeeHeader, 'lastPunch'>;
  /**
   * THE PERIOD'S RESOLVED DAYS — one entry per calendar date, from the server.
   *
   * It was `AttendanceDayDto[]`, the stored rows, and the view filled the gaps itself. That is
   * where this screen and the daily sheet came apart: the sheet asked the server what a date WAS
   * and this page inferred it from which rows it happened to be sent, so a date with punches and no
   * row showed nothing and a legacy `dayOff` row showed «يوم راحة» over real scans.
   */
  rows: AttendanceEmployeeDayDto[];
  summary: AttendanceEmployeeSummaryDto | undefined;
  loading: boolean;
  error?: unknown;
  period: PeriodState;
  onPeriodChange: (next: PeriodState) => void;
  /** Offered only where `attendance.export` is held — an employee reads their own month. */
  onExport?: () => void;
  /** Offered only where `attendance.decide` is held, and never on somebody's own page. */
  canDecide?: boolean;
  /** Inside the profile: the profile header already names the person. */
  compactHeader?: boolean;
  /**
   * Only these periods may be chosen: the ones the offline copy holds, while it is open (My
   * Attendance, offline-mode design §3.6). The picker then offers each by its month, and no
   * arrows, presets or typed range, which would ask for periods the phone does not hold.
   */
  savedPeriods?: readonly PeriodRange[] | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [deciding, setDeciding] = useState<AttendanceEmployeeDayDto | 'noRow' | null>(null);
  const [decidingDate, setDecidingDate] = useState<string>('');
  /**
   * The date the reader picked on the month calendar, so the daily record can highlight it.
   *
   * Clicking a cell on a two-year calendar and then hunting the same date in a list of 366 lines is
   * the kind of thing a screen should just do.
   */
  const [picked, setPicked] = useState<string | null>(null);
  /** The phone scan whose place is open on the map. */
  const [placed, setPlaced] = useState<OpenedPunch | null>(null);
  const { sort, onSort } = useDaySort();
  const workingTimes = useWorkingTimesInForce();

  const spanDays = (from: string, to: string): number =>
    (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000 + 1;

  /**
   * A hand-typed range is held to the same 92 days the server's export and recompute are capped
   * at — and, more immediately, to a page the screen can actually show: one request carries at
   * most `MAX_PAGE_SIZE` rows, so a longer range would quietly drop days off the end. The end the
   * reader did NOT just touch is the one that moves.
   */
  const setFrom = (from: string): void => {
    if (from === '') return;
    const to = period.to < from ? from : period.to;
    onPeriodChange({
      ...period,
      from,
      to: spanDays(from, to) > MAX_PERIOD_DAYS ? addDays(from, MAX_PERIOD_DAYS - 1) : to,
    });
  };
  const setTo = (to: string): void => {
    if (to === '') return;
    const from = to < period.from ? to : period.from;
    onPeriodChange({
      ...period,
      to,
      from: spanDays(from, to) > MAX_PERIOD_DAYS ? addDays(to, -(MAX_PERIOD_DAYS - 1)) : from,
    });
  };

  /**
   * The previous/next month arrows.
   *
   * They walk WHOLE MONTHS, which is the unit an attendance question is asked in: «did he come on
   * the 1st of the month?» is about a month, and «last month» only reaches one of them. `next` is
   * null in the month being lived, which is what disables the arrow — there is no month after it
   * to show, and an arrow that produced an empty future period would be a worse answer than none.
   * The floor is the employee's first scan: stepping back past the day the machines first saw them
   * can only draw blank months.
   */
  // `summary` is still loading when the picker is first drawn (the loading state renders it), so
  // the floor is simply unknown then and the arrow is offered — the server refuses a period before
  // the hire anyway, and an arrow disabled by a race would be worse than one that answers empty.
  const firstPunchDay =
    summary?.firstPunchAt === null || summary?.firstPunchAt === undefined
      ? null
      : summary.firstPunchAt.slice(0, 10);
  const prev = previousMonth(period.from);
  const next = nextMonth(period.from);
  const canGoBack = firstPunchDay === null || prev.to >= firstPunchDay;
  const step = (range: PeriodRange | null): void => {
    if (range === null) return;
    onPeriodChange({ key: 'custom', ...range });
  };

  const periodPicker = (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        onClick={() => step(prev)}
        disabled={!canGoBack}
        aria-label={t('attendanceView.prevMonth')}
        title={t('attendanceView.prevMonth')}
      >
        ‹
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => step(next)}
        disabled={next === null}
        aria-label={t('attendanceView.nextMonth')}
        title={t('attendanceView.nextMonth')}
      >
        ›
      </Button>
      <Segmented
        value={period.key}
        options={PERIOD_OPTIONS.map((key) => ({
          value: key,
          // «آخر 30 يومًا»: the text takes its days from the window itself, a count in the
          // reader's digits — handed nothing, it would show its own placeholder.
          label: t(`attendance.period.${key}`, key === 'last30' ? { n: LAST_N_DAYS } : undefined),
        }))}
        onChange={(key) =>
          onPeriodChange(key === 'custom' ? { ...period, key } : { key, ...periodRange(key) })
        }
      />
      {period.key === 'custom' && (
        <>
          <Input
            type="date"
            value={period.from}
            onChange={(e) => setFrom(e.target.value)}
            aria-label={t('attendance.period.from')}
            dir="ltr"
            className="w-auto"
          />
          <Input
            type="date"
            value={period.to}
            onChange={(e) => setTo(e.target.value)}
            aria-label={t('attendance.period.to')}
            dir="ltr"
            className="w-auto"
          />
        </>
      )}
    </span>
  );

  // While the offline copy is open, only the periods it holds, each by its month.
  const picker =
    savedPeriods === undefined ? (
      periodPicker
    ) : (
      <Segmented
        value={`${period.from}/${period.to}`}
        options={savedPeriods.map((range) => ({
          value: `${range.from}/${range.to}`,
          label: monthLabel(range, locale),
        }))}
        onChange={(value) => {
          const range = savedPeriods.find((saved) => `${saved.from}/${saved.to}` === value);
          if (range !== undefined) onPeriodChange({ key: 'custom', ...range });
        }}
      />
    );

  if (error !== undefined && error !== null) {
    return <ErrorState error={error} />;
  }
  // No figures yet: a screen of zeros reads as "this person attended nothing", which is a claim
  // about them rather than about the request still being in flight.
  if (summary === undefined) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">{picker}</div>
        <LoadingState />
      </div>
    );
  }

  const today = cairoToday();
  const byDate = new Map(rows.map((row) => [row.date.slice(0, 10), row]));

  /** The decide button for one day, offered only where the key is held and the day is not frozen. */
  const actionFor = (
    date: string,
    day: AttendanceEmployeeDayDto | null,
  ): JSX.Element | undefined => {
    if (!canDecide) return undefined;
    if (day !== null && day.frozen) return undefined;
    return (
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          setDecidingDate(date);
          setDeciding(day ?? 'noRow');
        }}
      >
        {t('attendance.decision.action')}
      </Button>
    );
  };

  // EVERY DATE OF THE PERIOD, oldest first. The calendar lays its weeks out by position, so a
  // missing date would shift every cell after it onto the wrong weekday; a date the engine has
  // concluded nothing about keeps its place and says «لا يوجد سجل».
  const days = datesBetween(period.from, period.to).map((date) => {
    const day = byDate.get(date) ?? null;
    const action = actionFor(date, day);
    return toEmployeeDay(date, day, {
      today,
      label: t,
      locale,
      onShowPlace: (scan) => setPlaced({ scan, name: header.name }),
      ...(action === undefined ? {} : { action }),
    });
  });

  /** The dialog speaks the sheet's row shape; this is the same day, said in its words. */
  const decidingRow: AttendanceSheetRowDto | null =
    deciding === null
      ? null
      : {
          employeeId,
          comment: null,
          arrivedLateMinutes: null,
          completedShift: false,
          arrivalBy: null,
          departureBy: null,
          employeeCode: header.code,
          employeeName: header.name,
          employeePhotoFileId: null,
          employeeDepartment: null,
          employeeBranch: null,
          employeeJobTitle: null,
          punchCount: 0,
          checkInCount: 0,
          checkOutCount: 0,
          // The dialog shows no figures — it is deciding what the day WAS, not reporting it.
          figures: NO_FIGURES,
          branchId: '',
          date: decidingDate,
          status: 'pending',
          expectedStartAt: null,
          expectedEndAt: null,
          // The dialog decides a DATE, and it is handed no row at all: a decision is an INPUT to
          // the derivation, not an edit of a row, so the row it would have edited is irrelevant to
          // it. It was passed the stored row before, which made a provisional day undecidable —
          // exactly the days somebody most wants to decide.
          day: null,
          provisionalDay: null,
        };

  return (
    <>
      <EmployeeAttendanceView
        employee={{
          ...header,
          lastPunch:
            summary.lastPunchAt === null
              ? null
              : formatBusinessDateTime(summary.lastPunchAt, locale),
        }}
        periodPicker={picker}
        periodLabel={rangeLabel(period, locale)}
        sort={sort}
        onSort={onSort}
        kpis={{
          daysPresent: summary.daysPresent,
          daysExpected: summary.daysExpected,
          usualArrival: summary.usualArrival,
          usualDeparture: summary.usualDeparture,
          avgWorked: summary.avgWorkedMinutes,
          totalWorked: summary.totalWorkedMinutes,
          lateDays: summary.lateDays,
          lateDoneDays: summary.lateDoneDays,
          lateMinutesTotal: summary.lateMinutesTotal,
          shortfallTotal: summary.shortfallMinutesTotal,
          absentDays: summary.absentDays,
          incompleteDays: summary.incompleteDays,
        }}
        days={days}
        dayStart={summary.dayStart}
        grace={summary.graceMinutes}
        workingTimes={workingTimes}
        today={today}
        picked={picked}
        onPickDay={setPicked}
        compactHeader={compactHeader}
        {...(onExport === undefined ? {} : { onExport })}
      />
      {loading && <span className="sr-only">{t('common.loading')}</span>}
      {decidingRow !== null && (
        <DayDecisionDialog
          row={decidingRow}
          onClose={() => {
            setDeciding(null);
            setDecidingDate('');
          }}
        />
      )}
      {placed !== null && <PunchPlaceDialog punch={placed} onClose={() => setPlaced(null)} />}
    </>
  );
};
