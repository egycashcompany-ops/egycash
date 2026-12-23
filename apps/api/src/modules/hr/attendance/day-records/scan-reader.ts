// THE DAY ENGINE'S READING OF SCANS, FOR A CALLER THAT HOLDS THEM — which of these are that date's?
//
// `computeDay` answers it on the way to writing a row, and the screens on the way to drawing one.
// An approved correction asks it of scans it is about to replace, and of the same scans with the
// correction already among them, so the question is put here without a database behind it: what each
// date expects of the person is resolved once, and the reading is then pure.
import { HrAttendanceSettingKeys } from '@ecms/contracts';
import { settingsService } from '../../../../platform/settings';
import { addDays, cairoCalendarDate, dateOnlyIso } from '../../shared/business-date';
import { type EmployeeDoc } from '../../employee-management/employees';
import { attributePunches, punchWindowFor, type EnginePunch, type EngineShift } from './derive-day';
import { departmentHoursMap, expectationsForDate } from './expectations';
import { beforeArrivals, punchesByScan, scanWindowFor } from './scan-pairing';

export interface ScanReader {
  /** Every instant any of the dates reads a scan from, inclusive. */
  window: { from: Date; to: Date };
  /** What is expected on one of the dates; null when nothing is. */
  shiftOn: (date: Date) => EngineShift | null;
  /** The scans of one of the dates, by the rule `computeDay` counts them with; any order in. */
  read: <P extends EnginePunch>(date: Date, punches: readonly P[]) => P[];
}

/**
 * The date a proposed check-in is for: the one its request names, unless the check-in is plainly
 * another's — a request opened on one day and typed for a different one, since the form has no box
 * for the date. With hours expected on the named date that is the engine's own test, half a day of
 * their start (`attributePunches`); with none, its Cairo date, or the night of it until 03:00.
 */
export const dateOfCheckIn = (named: Date, at: Date, shift: EngineShift | null): Date => {
  const scannedOn = cairoCalendarDate(at);
  const checkIn: EnginePunch = { at, direction: 'in', source: 'manual', branchIdAtPunch: null };
  const stands =
    shift !== null
      ? attributePunches(named, shift, [checkIn]).length === 1
      : dateOnlyIso(scannedOn) === dateOnlyIso(named) ||
        (dateOnlyIso(addDays(scannedOn, -1)) === dateOnlyIso(named) &&
          beforeArrivals(at, scannedOn));
  return stands ? named : scannedOn;
};

export const scanReaderFor = async (
  employee: EmployeeDoc,
  dates: readonly Date[],
): Promise<ScanReader> => {
  const id = String(employee._id);
  const { branchId, departmentId } = employee.employment;
  const subject = {
    id,
    branchId: String(branchId),
    departmentId: departmentId == null ? null : String(departmentId),
  };
  const [hoursMap, minPunchGapMinutes, ...expected] = await Promise.all([
    departmentHoursMap(),
    settingsService.resolve<number>(HrAttendanceSettingKeys.MinPunchGapMinutes, {
      userId: null,
      branchId: null,
    }),
    ...dates.map((date) => expectationsForDate([subject], date)),
  ]);
  const shifts = new Map<string, EngineShift | null>(
    dates.map((date, i) => [dateOnlyIso(date), expected[i]?.get(id)?.shift ?? null]),
  );
  const pairing = {
    departmentHours:
      subject.departmentId === null ? null : (hoursMap[subject.departmentId]?.hours ?? null),
    minPunchGapMinutes,
  };
  const shiftOn = (date: Date): EngineShift | null => shifts.get(dateOnlyIso(date)) ?? null;
  const windowOf = (date: Date): { from: Date; to: Date } => {
    const shift = shiftOn(date);
    return shift === null ? scanWindowFor(date) : punchWindowFor(date, shift);
  };
  const windows = dates.map(windowOf);

  return {
    window: {
      from: new Date(Math.min(...windows.map((w) => w.from.getTime()))),
      to: new Date(Math.max(...windows.map((w) => w.to.getTime()))),
    },
    shiftOn,
    read: (date, punches) => {
      const { from, to } = windowOf(date);
      const inWindow = punches.filter((p) => p.at >= from && p.at <= to);
      const shift = shiftOn(date);
      return shift === null
        ? punchesByScan(date, inWindow, pairing)
        : attributePunches(date, shift, inWindow);
    },
  };
};
