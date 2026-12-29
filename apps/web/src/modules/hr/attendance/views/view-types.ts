// View models for the attendance screens. These components only draw: the page maps its DTOs to
// these shapes and passes them in. Times are minutes after the work day's midnight (Cairo), so a
// night-shift check-out after midnight is simply > 1440. `null` means "no value", never zero.

import type {
  AttendanceArrivalSlotDto,
  AttendanceSheetMethod,
  AttendanceSheetPlaceDto,
  AttendanceShiftStartDto,
  AttendanceTimeOriginDto,
} from '@ecms/contracts';
import type { SheetBucket, SheetPick } from '../sheet-buckets';

export type ViewStatus =
  | 'present'
  | 'late'
  | 'earlyLeave' // present, and left before the hour they were due to
  | 'lateAndEarly'
  // A check-in with no check-out, on ANY date. «حضر فقط», and every figure on such a day is blank
  // rather than zero — the owner's ruling of 18 November, which also removed the separate «في
  // العمل» reading this list used to carry for today.
  | 'incomplete'
  // A check-out with no check-in before it: «انصراف فقط». The time is the departure, never an arrival.
  | 'checkedOutOnly'
  | 'notYetIn'
  | 'absent'
  | 'onLeave'
  | 'dayOff'
  | 'holiday'
  | 'noSchedule'
  // The engine has concluded nothing about this date — before the hire, after the exit, or a day
  // the nightly pass has not reached. It is NOT a rest day, and it must not be drawn as one.
  | 'noRecord'
  // «بدل» — a day off given in place of a worked one. Drawn like a rest day, named as itself.
  | 'substituteDay'
  // «مأمورية» — worked away from the post, with no punches; an attended day (E-1).
  | 'mission'
  // «أخرى» — what was written of it says what it was. No attendance and no absence.
  | 'other';

export interface TimeSpan {
  start: number;
  end: number;
}

export interface SheetRow {
  id: string;
  name: string;
  code: string;
  photoUrl?: string | null;
  /** The profile photo's file, so the page can draw the face (`avatar`). */
  photoFileId?: string | null;
  /** The face, drawn by the page (it fetches the photo); initials when absent. */
  avatar?: React.ReactNode;
  department?: string | null;
  jobTitle?: string | null;
  branch?: string | null;
  status: ViewStatus;
  /** The filter this person is under, which is also the colour beside their name. */
  bucket?: SheetBucket;
  expected: TimeSpan | null;
  inAt: number | null;
  outAt: number | null;
  /** How each time was recorded: a finger on a machine, a phone inside an area, or HR. */
  inBy?: AttendanceTimeOriginDto | null;
  outBy?: AttendanceTimeOriginDto | null;
  /**
   * The day's figures, in minutes, and `null` MEANS NULL: nothing was measured, so nothing is
   * drawn. A day with a check-in and no check-out carries null in all three, which is why the
   * sheet can show «حضر فقط» beside an arrival time and no hours — the case that used to read
   * «ساعات العمل 0:00» against somebody still at work.
   */
  worked: number | null;
  /** Minutes since the arrival, today only, for somebody still in before the end of their hours. */
  soFar: number | null;
  /** The minutes the day was to hold. */
  required: number | null;
  /** The engine's figure; on a day with no check-out yet, how long after the start they arrived. */
  lateMinutes: number | null;
  /** The hours due were worked, whenever they began. */
  completedShift: boolean;
  /** «انصراف مبكر» — the engine's figure, shown under the status pill beside the late minutes. */
  earlyLeaveMinutes: number | null;
  /** How much of the required day is missing — «النقص». Different from `lateMinutes`. */
  shortfallMinutes: number | null;
  /** Approved / derived overtime in minutes; both 0 hides the cell. */
  overtimeApproved: number;
  overtimeDerived: number;
  /** Short tags such as «بصمة يدوية» or «قرار مدير», and what was written of an «أخرى» day. */
  tags: string[];
  /** The button for what this day is waiting on, when it is waiting on something. */
  needs?: React.ReactNode;
  /** The row's other buttons («اتخاذ قرار», «اعتماد الإضافي»). */
  actions?: React.ReactNode;
}

/** The sheet's tiles, each of them also a filter (`sheet-buckets.ts`). */
export type SheetFilter = 'all' | SheetPick;

export interface SheetSummary {
  employees: number;
  counts: Record<SheetPick, number>;
  /** How many checked in each way, whichever way is being asked for. */
  byMethod: Record<AttendanceSheetMethod, number>;
  /** When everybody came, five minutes at a time. */
  arrivals: AttendanceArrivalSlotDto[];
  /** The people asked for: when they came, and where they are, the most first. Not here yet: null. */
  graph: { arrivals: AttendanceArrivalSlotDto[]; places: AttendanceSheetPlaceDto[] } | null;
  /** Every hour somebody here is due to start at, and whose it is. */
  shiftStarts: AttendanceShiftStartDto[];
  /** When work starts for most of them, in minutes after midnight; `null` when nobody has hours. */
  dayStart: number | null;
  /**
   * The scans this sheet CANNOT show: machine ids that map to no employee, so they have no line to
   * sit on and no bucket to be counted in. `null` where the reader may not see them.
   *
   * It is drawn beside the band rather than folded into it, because it is not a count OF the
   * company — `identities` is a count of machine ids, and ECMS does not know who is behind them.
   * Saying nothing is what let thirty-nine people at the door read as five on screen.
   */
  unlinked: { identities: number; rows: number } | null;
}

export interface EmployeeHeader {
  /** May be empty where the login has no employee file — the avatar then shows no initials. */
  name: string;
  code: string;
  photoUrl?: string | null;
  department?: string | null;
  branch?: string | null;
  jobTitle?: string | null;
  /** Already formatted, e.g. «الاثنين 16 نوفمبر 2026، 9:38 ص». */
  lastPunch?: string | null;
}

export interface EmployeeKpis {
  daysPresent: number;
  daysExpected: number;
  /** Average first check-in / last check-out over the period, minutes after midnight. */
  usualArrival: number | null;
  usualDeparture: number | null;
  /** Average worked minutes over the days that have both scans, and their total. */
  avgWorked: number | null;
  totalWorked: number;
  lateDays: number;
  /** Of those, the days whose hours were completed all the same. */
  lateDoneDays: number;
  lateMinutesTotal: number;
  /** «إجمالي النقص» — the period's missing time, which is the figure a deduction reads. */
  shortfallTotal: number;
  absentDays: number;
  incompleteDays: number;
}

export interface EmployeeDay {
  /** ISO date, YYYY-MM-DD. */
  date: string;
  status: ViewStatus;
  inAt: number | null;
  outAt: number | null;
  expected: TimeSpan | null;
  /** Worked minutes; null when it cannot be counted (no check-out). */
  worked: number | null;
  lateMinutes: number | null;
  /** The hours due were worked, whenever they began. */
  completedShift: boolean;
  /**
   * «انصراف مبكر» — the expected end minus the departure, when the day fell short. The ENGINE
   * decides it (`derive-day.ts`): under the flexible-hours rule leaving before the hour costs
   * nothing once the hours are complete, so this is 0 on a day that is only `present`. The views
   * draw it only on a day whose status already says `earlyLeave` or `lateAndEarly`, and never
   * compute it themselves.
   */
  earlyLeave: number | null;
  /** The day's missing time, or null when the day cannot be judged. */
  shortfall: number | null;
  /** What the day held beyond the hours due, as the engine counts it. */
  overtime?: number | null;
  tags: string[];
  /** Optional per-day action (e.g. «اتخاذ قرار»). */
  action?: React.ReactNode;
  /** Every scan of the day, in order — the scan log. Empty when there were none. */
  scans?: ScanEntry[];
  /** Scans beyond the counted arrival and departure; the «N repeats» badge shows only when > 0. */
  repeats?: number;
}

/** One scan in the employee's scan log. */
export interface ScanEntry {
  /** Cairo wall clock to the second, «08:59:41». */
  time: string;
  /** Days after the work date the scan fell on (a night or 24-hour shift's check-out). */
  dayOffset: number;
  direction: 'in' | 'out' | 'unknown';
  role: 'arrival' | 'departure' | 'repeat';
  /**
   * Who wrote the scan — the contract's punch sources, spelled out (this file imports nothing).
   * `mobile` is the phone check-in: it has no device, so the log names its source instead.
   * `view-types.spec.ts` pins the list against the contract's.
   */
  source: 'device' | 'manual' | 'regularization' | 'web' | 'mobile';
  device: string | null;
  branch: string | null;
  /**
   * A phone scan's place: the attendance area it was accepted in, and the page's own way to show
   * the point on a map. Absent on every other source.
   */
  place?: { area: string | null; onOpen?: () => void };
}

/**
 * THE COLUMNS THE SHEET CAN BE ORDERED BY.
 *
 * Spelled out here rather than imported from `@ecms/contracts` because this file is the views'
 * own vocabulary and deliberately imports nothing — the components only draw, and the page maps
 * its DTOs to these shapes. The two lists must agree all the same, since the value travels to the
 * server as `sortBy`, so `view-types.spec.ts` asserts they do.
 */
export type SheetSortKey =
  'checkIn' | 'checkOut' | 'worked' | 'late' | 'shortfall' | 'name' | 'code' | 'status';

export interface SheetSort {
  by: SheetSortKey;
  dir: 'asc' | 'desc';
}

/**
 * THE COLUMNS AN EMPLOYEE'S DAILY RECORD CAN BE ORDERED BY — the date and the three figures a
 * reader scans a month for. Fewer than the sheet's, because a period is one person: their name,
 * code and status do not vary down the list in a way worth sorting on.
 */
export type EmployeeDaySort = 'date' | 'checkIn' | 'checkOut' | 'worked';

export interface EmployeeDaysSort {
  by: EmployeeDaySort;
  dir: 'asc' | 'desc';
}
