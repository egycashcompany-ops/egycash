// The daily sheet's tiles: which people each one counts, filters to and exports.
//
// Everybody is in exactly one of them, and those who came are there by WHEN THEY CAME, on time or late,
// whatever happened after; the late who stayed on until their hours were done are a tile of their own.
// So the three are the colours of the graph, and together they are the big number over it. How the day ENDED is a second question about the same people (`ENDINGS`): they left
// early, or never checked out. `sheet-buckets.spec.ts` holds the sums against the contract.
import {
  HR_DAY_PARTS,
  arrivalOf,
  type AttendanceDayStatus,
  type AttendanceSheetArrivalFilter,
  type AttendanceSheetRowDto,
  type AttendanceSheetSummaryDto,
} from '@ecms/contracts';

export const SHEET_BUCKETS = [
  'onTime',
  'late',
  'lateDone',
  'earlyLeaveCol',
  'noCheckOut',
  'noCheckIn',
  'absent',
  'notYetIn',
  'onLeave',
  'noRecord',
  'noSchedule',
  'offDay',
  'other',
] as const;
export type SheetBucket = (typeof SHEET_BUCKETS)[number];

/**
 * Several tiles at once, which only a link asks for: a figure of the HR home page, opened. One has a
 * button of its own only while it is what is asked for, so the tiles still add up to everybody.
 */
export const SHEET_GROUPS = ['came', 'anyLate', 'notCome', 'off'] as const;
export type SheetGroup = (typeof SHEET_GROUPS)[number];
/** What the page can be narrowed to. */
export type SheetPick = SheetBucket | SheetGroup;

/** What only exists where somebody's day is measured against hours. */
export const MEASURED: readonly SheetPick[] = [
  'late',
  'lateDone',
  'anyLate',
  'earlyLeaveCol',
  'noSchedule',
];

/** With no hours in force nobody is «on time»: they are present. */
export const bucketName = (key: SheetPick, measured: boolean): SheetPick | 'present' =>
  key === 'onTime' && !measured ? 'present' : key;

/** People already counted as on time or late, asked about by how their day ended. */
export const ENDINGS: readonly SheetBucket[] = ['earlyLeaveCol', 'noCheckOut'];

/** Those who checked in: each is on time or late, by when they came and not by the hours they worked. */
const CAME: AttendanceDayStatus[] = [
  'present',
  'mission',
  'late',
  'lateAndEarly',
  'earlyLeave',
  'checkedIn',
];

export interface BucketQuery {
  /** Empty: nobody can be in it on such a day. */
  status: AttendanceDayStatus[];
  /** Asked only of those who came, who are split between three tiles. */
  arrival?: AttendanceSheetArrivalFilter;
}

/** `live`: the day shown is not over yet. */
export const bucketQueries = (live: boolean): Record<SheetPick, BucketQuery> => ({
  // A mission is a day at work for the company, away from the machine (E-1).
  onTime: { status: CAME, arrival: 'onTime' },
  late: { status: CAME, arrival: 'late' },
  lateDone: { status: CAME, arrival: 'lateDone' },
  earlyLeaveCol: { status: ['earlyLeave', 'lateAndEarly'] },
  // While the day lasts, somebody who has not checked out is somebody still at work.
  noCheckOut: { status: live ? [] : ['checkedIn'] },
  noCheckIn: { status: ['checkedOut'] },
  absent: { status: ['absent'] },
  notYetIn: { status: ['pending'] },
  onLeave: { status: ['onLeave'] },
  // `incomplete` is a legacy value nothing derives any more; it means what `noRecord` means.
  noRecord: { status: ['noRecord', 'incomplete'] },
  noSchedule: { status: ['noSchedule'] },
  // «بدل» is a day off that is not deducted (D-SO-3), which the owner keeps apart from leave.
  offDay: { status: ['weekend', 'holiday', 'dayOff', 'substituteDay'] },
  // «أخرى» is not a rest day anybody gave: its own tile, so whoever reads the comments finds them.
  other: { status: ['other'] },
  // The home page's own parts of the day (`HR_DAY_PARTS`), so its figure and this list are one count.
  came: { status: [...HR_DAY_PARTS.came] },
  anyLate: { status: [...HR_DAY_PARTS.came], arrival: 'anyLate' },
  notCome: { status: [...HR_DAY_PARTS.notCome] },
  off: { status: [...HR_DAY_PARTS.off] },
});

const isGroup = (value: string | null): value is SheetGroup =>
  (SHEET_GROUPS as readonly (string | null)[]).includes(value);

export const isPick = (value: string | null): value is SheetPick =>
  (SHEET_BUCKETS as readonly (string | null)[]).includes(value) || isGroup(value);

/** The buttons there are: every tile, and the group a link asked for. */
export const picksOf = (active: SheetPick | 'all'): readonly SheetPick[] =>
  isGroup(active) ? [active, ...SHEET_BUCKETS] : SHEET_BUCKETS;

/** How many people a tile stands for, over the whole filtered day. */
export const countIn = (
  { status, arrival }: BucketQuery,
  day: Pick<AttendanceSheetSummaryDto, 'byStatus' | 'cameLate' | 'cameLateDone'>,
): number => {
  if (arrival === 'late') return day.cameLate;
  if (arrival === 'anyLate') return day.cameLate + day.cameLateDone;
  if (arrival === 'lateDone') return day.cameLateDone;
  const all = status.reduce((sum, one) => sum + (day.byStatus[one] ?? 0), 0);
  return arrival === 'onTime' ? all - day.cameLate - day.cameLateDone : all;
};

/** Every count the page can be narrowed to, of a day or of one branch of it. */
export const countsOf = (
  day: Pick<AttendanceSheetSummaryDto, 'byStatus' | 'cameLate' | 'cameLateDone'>,
  live: boolean,
): Record<SheetPick, number> => {
  const queries = bucketQueries(live);
  return Object.fromEntries(
    [...SHEET_BUCKETS, ...SHEET_GROUPS].map((key) => [key, countIn(queries[key], day)]),
  ) as Record<SheetPick, number>;
};

/** Those who came to work. */
export const cameIn = (counts: Record<SheetBucket, number>): number =>
  counts.onTime + counts.late + counts.lateDone + counts.noCheckIn;

type Judged = Pick<AttendanceSheetRowDto, 'status' | 'arrivedLateMinutes' | 'completedShift'>;

/** Whether somebody is one of the people a tile counts. */
export const isIn = (key: SheetPick, row: Judged, live: boolean): boolean => {
  const { status, arrival } = bucketQueries(live)[key];
  if (!status.includes(row.status)) return false;
  if (arrival === undefined) return true;
  const came = arrivalOf(row);
  return arrival === 'anyLate' ? came === 'late' || came === 'lateDone' : came === arrival;
};

/**
 * What a line shows somebody as: late first, then left early, and on time only when neither. Whoever
 * checked in came, so a missing check-out is said beside that (`stamps.ts`) and never in place of it.
 */
const SHOWN_AS: readonly SheetBucket[] = [
  'late',
  'lateDone',
  'earlyLeaveCol',
  ...SHEET_BUCKETS.filter((key) => key !== 'noCheckOut'),
];
export const bucketOf = (row: Judged, live: boolean): SheetBucket =>
  SHOWN_AS.find((key) => isIn(key, row, live)) ?? 'noRecord';
