// Which days of a leave year may be proposed (leave design §19). PURE: the year, the work calendar and
// the leaves already filed in; the days out. Every day is a `YYYY-MM-DD`.
import { addDaysYmd, ymdOf, ymdToUtcDate } from '@ecms/contracts';
import { isoWeekday } from '../../shared/business-date';
import { type LeaveSpanTaken } from '../leave-requests';

export interface PlanCalendar {
  /** The leave year's first and last day. */
  from: string;
  to: string;
  today: string;
  /** ISO weekdays of rest. */
  weekendDays: readonly number[];
  holidays: ReadonlySet<string>;
}

type FiledSpan = Pick<LeaveSpanTaken, 'startDate' | 'endDate' | 'actualReturnDate'>;

/** A day the balance is counted on: neither rest nor a public holiday. */
const isWorked = ({ weekendDays, holidays }: PlanCalendar, day: string): boolean =>
  !holidays.has(day) && !weekendDays.includes(isoWeekday(ymdToUtcDate(day)));

/** The working days of the year that filed leaves take, in order. */
export const filedDays = (calendar: PlanCalendar, spans: readonly FiledSpan[]): string[] => {
  const days = new Set<string>();
  for (const { startDate, endDate, actualReturnDate } of spans) {
    const last = ymdOf(endDate);
    // The day of the return is worked: the leave ended the day before it.
    const kept = actualReturnDate === null ? last : addDaysYmd(ymdOf(actualReturnDate), -1);
    const end = [last, kept, calendar.to].sort()[0]!;
    const start = ymdOf(startDate);
    for (
      let day = start < calendar.from ? calendar.from : start;
      day <= end;
      day = addDaysYmd(day, 1)
    ) {
      if (isWorked(calendar, day)) days.add(day);
    }
  }
  return [...days].sort();
};

/** May this day be proposed: a working day of the year, not passed and with no leave filed on it. */
export const isOpenDay = (
  calendar: PlanCalendar,
  filed: ReadonlySet<string>,
  day: string,
): boolean =>
  day >= calendar.from &&
  day >= calendar.today &&
  day <= calendar.to &&
  isWorked(calendar, day) &&
  !filed.has(day);
