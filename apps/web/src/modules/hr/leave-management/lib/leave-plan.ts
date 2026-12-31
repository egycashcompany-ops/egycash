// «مقترح الإجازات السنوية»: the days of the leave year an employee proposes to take. A proposal and
// no more — no day of it is reserved, deducted or filed. What the calendar draws is worked out here.

/** One day of a leave that was really filed: waiting, approved or taken. */
export interface LeavePlanTakenDay {
  date: string;
}

export interface LeavePlanDto {
  /** The leave year, 25 December to 24 December, first and last day included. */
  from: string;
  to: string;
  /** What is left of the annual balance now. The proposal never changes it. */
  available: number;
  /** The proposed days, working days only. */
  dates: string[];
  taken: LeavePlanTakenDay[];
  updatedAt: string | null;
}

export interface TeamLeavePlanDto extends Pick<
  LeavePlanDto,
  'available' | 'dates' | 'taken' | 'updatedAt'
> {
  employeeId: string;
  code: string;
  name: string;
  jobTitle: string | null;
  branch: string | null;
}

export interface TeamLeavePlansDto extends Pick<LeavePlanDto, 'from' | 'to'> {
  people: TeamLeavePlanDto[];
}

const DAY = 86_400_000;
const at = (date: string): Date => new Date(`${date}T00:00:00Z`);
const ymd = (day: Date): string => day.toISOString().slice(0, 10);

export const addDays = (date: string, days: number): string =>
  ymd(new Date(at(date).getTime() + days * DAY));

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
  for (let day = from; day <= to; day = addDays(day, 1)) {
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
    let next = last === undefined ? null : addDays(last.to, 1);
    while (next !== null && next < date && isOff(next)) next = addDays(next, 1);
    if (last !== undefined && next === date) {
      last.to = date;
      last.days += 1;
    } else periods.push({ from: date, to: date, days: 1 });
  }
  return periods;
};
