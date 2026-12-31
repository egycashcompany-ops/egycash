// «مقترح الإجازات السنوية»: the days of the leave year an employee proposes to take. A proposal and
// no more — no day of it is reserved, deducted or filed. What the calendar draws is worked out here.
import { addDaysYmd } from '@ecms/contracts';

const at = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** ISO weekday, Monday 1 to Sunday 7, as the work calendar names its rest days. */
export const isoWeekday = (date: string): number => at(date).getUTCDay() || 7;

export interface PlanMonth {
  /** `2027-01` */
  key: string;
  days: string[];
  /** Empty cells before the first day. The week starts on Saturday. */
  pad: number;
}

export const monthsBetween = (from: string, to: string): PlanMonth[] => {
  const months: PlanMonth[] = [];
  for (let day = from; day <= to; day = addDaysYmd(day, 1)) {
    const key = day.slice(0, 7);
    const last = months[months.length - 1];
    if (last?.key === key) last.days.push(day);
    else months.push({ key, days: [day], pad: (at(day).getUTCDay() + 1) % 7 });
  }
  return months;
};

export interface PlanPeriod {
  from: string;
  to: string;
  /** Working days, which is what a leave takes from the balance. */
  days: number;
}

/** The proposed days as periods: Thursday and the Sunday after it are one, the weekend between them. */
export const planPeriods = (
  dates: Iterable<string>,
  isOff: (date: string) => boolean,
): PlanPeriod[] => {
  const periods: PlanPeriod[] = [];
  for (const date of [...dates].sort()) {
    const last = periods[periods.length - 1];
    let next = last === undefined ? null : addDaysYmd(last.to, 1);
    while (next !== null && next < date && isOff(next)) next = addDaysYmd(next, 1);
    if (last !== undefined && next === date) {
      last.to = date;
      last.days += 1;
    } else periods.push({ from: date, to: date, days: 1 });
  }
  return periods;
};
