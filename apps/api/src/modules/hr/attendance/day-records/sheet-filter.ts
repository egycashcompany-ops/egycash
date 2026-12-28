// The daily sheet's quick filters, applied to resolved rows. One function for the screen, the CSV and
// the PDF report, so the three can never hold different people.
import {
  arrivalOf,
  arrivedLate,
  sheetMethodOf,
  type AttendanceArrivalSlotDto,
  type AttendanceDayStatus,
  type AttendanceSheetArrivalFilter,
  type AttendanceSheetMethod,
  type AttendanceSheetPlaceDto,
  type AttendanceSheetRowDto,
  type AttendanceShiftStartDto,
  type LocalizedString,
} from '@ecms/contracts';
import { cairoMinutesOfDay } from './period-figures';

/** Minutes past the hour somebody was due, when beyond the grace; 0 otherwise. */
export const minutesLate = (firstIn: Date, due: Date, graceMinutes: number): number => {
  const minutes = Math.floor((firstIn.getTime() - due.getTime()) / 60_000);
  return minutes > graceMinutes ? minutes : 0;
};

const CAME: readonly AttendanceDayStatus[] = [
  'present',
  'checkedIn',
  'late',
  'earlyLeave',
  'lateAndEarly',
];

/** How late somebody arrived for the hours they were due; `null` with no arrival to judge, or no hours. */
export const arrivedLateMinutes = (
  status: AttendanceDayStatus,
  firstIn: Date | null,
  expected: { start: Date; shift: { graceInMinutes: number } } | null,
): number | null =>
  firstIn === null || expected === null || !CAME.includes(status)
    ? null
    : minutesLate(firstIn, expected.start, expected.shift.graceInMinutes);

/**
 * Whether the hours due were worked. Counted on the clock's minutes as well as the engine's, which
 * drop the seconds: in at 9:20:40 and out at 5:20:10 is 9:20 to 5:20 to everybody who reads it.
 */
export const completedShift = (
  firstIn: Date | null,
  lastOut: Date | null,
  figures: { workedMinutes: number | null; shortfallMinutes: number | null },
): boolean => {
  if (firstIn === null || lastOut === null || figures.workedMinutes === null) return false;
  const minute = (at: Date): number => Math.floor(at.getTime() / 60_000);
  const short = figures.shortfallMinutes ?? 0;
  return minute(lastOut) - minute(firstIn) - figures.workedMinutes >= short;
};

/** When somebody first checked in, in minutes after Cairo midnight; `null` when they have not. */
const arrivedAt = (row: AttendanceSheetRowDto): number | null => {
  const at = row.day?.firstInAt ?? row.provisionalDay?.firstInAt ?? null;
  return at === null ? null : cairoMinutesOfDay(new Date(at));
};

export const filterSheetRows = (
  rows: readonly AttendanceSheetRowDto[],
  filter: {
    status?: readonly AttendanceDayStatus[] | undefined;
    arrival?: AttendanceSheetArrivalFilter | undefined;
    method?: AttendanceSheetMethod | undefined;
    cameFrom?: number | undefined;
    cameTo?: number | undefined;
  },
): AttendanceSheetRowDto[] => {
  const wanted = filter.status ?? [];
  const { cameFrom = 0, cameTo = 1440 } = filter;
  const byTime = filter.cameFrom !== undefined || filter.cameTo !== undefined;
  return rows.filter((row) => {
    if (wanted.length > 0 && !wanted.includes(row.status)) return false;
    if (filter.method !== undefined && sheetMethodOf(row) !== filter.method) return false;
    if (byTime) {
      const at = arrivedAt(row);
      if (at === null || at < cameFrom || at >= cameTo) return false;
    }
    if (filter.arrival === 'anyLate') return arrivedLate(row);
    return filter.arrival === undefined || arrivalOf(row) === filter.arrival;
  });
};

/** How many people checked in each way. */
export const countMethods = (
  rows: readonly AttendanceSheetRowDto[],
): Record<AttendanceSheetMethod, number> => {
  const counts = { fingerprint: 0, phone: 0 };
  for (const row of rows) {
    const method = sheetMethodOf(row);
    if (method !== null) counts[method] += 1;
  }
  return counts;
};

/**
 * Where the `asked` are, among `everybody`: by branch, or by department when everybody is in one
 * branch. The most first.
 */
export const placesOf = (
  asked: readonly AttendanceSheetRowDto[],
  everybody: readonly AttendanceSheetRowDto[],
): AttendanceSheetPlaceDto[] => {
  const byBranch = new Set(everybody.map((row) => row.branchId)).size > 1;
  // A department is a record of its own in every branch, so within one branch its name is enough.
  const keyOf = (row: AttendanceSheetRowDto): string =>
    byBranch ? row.branchId : (row.employeeDepartment?.ar ?? '');
  const places = new Map<string, AttendanceSheetPlaceDto>();
  for (const row of everybody) {
    const name = byBranch ? row.employeeBranch : row.employeeDepartment;
    if (name === null) continue;
    const place = places.get(keyOf(row)) ?? {
      branchId: byBranch ? row.branchId : null,
      name,
      count: 0,
      total: 0,
    };
    place.total += 1;
    places.set(keyOf(row), place);
  }
  for (const row of asked) {
    const place = places.get(keyOf(row));
    if (place !== undefined) place.count += 1;
  }
  return [...places.values()].filter((one) => one.count > 0).sort((a, b) => b.count - a.count);
};

/** Each hour people are due to start at, and the departments they are in, earliest first. */
export const shiftStartsOf = (
  people: readonly {
    at: number;
    department: LocalizedString | null;
    branch: LocalizedString | null;
  }[],
): AttendanceShiftStartDto[] => {
  // The branches of one department each have hours of their own, so its name alone may be half an answer.
  const hoursOf = new Map<string, Set<number>>();
  const starts = new Map<
    number,
    Map<string, { name: LocalizedString; branches: Map<string, LocalizedString> }>
  >();
  for (const { at, department, branch } of people) {
    const here = starts.get(at) ?? new Map();
    starts.set(at, here);
    if (department === null) continue;
    const key = department.ar;
    hoursOf.set(key, (hoursOf.get(key) ?? new Set()).add(at));
    const one = here.get(key) ?? { name: department, branches: new Map() };
    if (branch !== null) one.branches.set(branch.ar, branch);
    here.set(key, one);
  }
  return [...starts]
    .map(([at, here]) => ({
      at,
      departments: [...here].map(([key, { name, branches }]) => ({
        name,
        branches: (hoursOf.get(key)?.size ?? 0) > 1 ? [...branches.values()] : null,
      })),
    }))
    .sort((a, b) => a.at - b.at);
};

const SLOT_MINUTES = 5;

/** Every first check-in, counted into its five minutes, and how many of them came late. */
export const arrivalSlots = (
  rows: readonly AttendanceSheetRowDto[],
): AttendanceArrivalSlotDto[] => {
  const slots = new Map<number, AttendanceArrivalSlotDto>();
  for (const row of rows) {
    const at = arrivedAt(row);
    if (at === null) continue;
    const start = Math.floor(at / SLOT_MINUTES) * SLOT_MINUTES;
    const slot = slots.get(start) ?? { slot: start, count: 0, late: 0, lateDone: 0 };
    slot.count += 1;
    const arrival = arrivalOf(row);
    if (arrival !== 'onTime') slot[arrival] += 1;
    slots.set(start, slot);
  }
  return [...slots.values()].sort((a, b) => a.slot - b.slot);
};
