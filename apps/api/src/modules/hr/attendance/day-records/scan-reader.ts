// THE DAY ENGINE'S READING OF SCANS, FOR A CALLER THAT HOLDS THEM — which of these are that date's?
//
// `computeDay` answers it on the way to writing a row, and the screens on the way to drawing one.
// An approved correction asks it of scans it is about to replace, and of the same scans with the
// correction already among them, so the question is put here without a database behind it: what each
// date expects of the person is resolved once, and the reading is then pure.
import { HrAttendanceSettingKeys } from '@ecms/contracts';
import { settingsService } from '../../../../platform/settings';
import { dateOnlyIso } from '../../shared/business-date';
import { type EmployeeDoc } from '../../employee-management/employees';
import { countedPair, type EnginePunch, type EngineShift } from './derive-day';
import { departmentHoursMap, expectationsForDate } from './expectations';
import { loadWindowFor, punchesOfDate } from './scan-pairing';

export interface ScanReader {
  /** Every instant any of the dates reads a scan from, inclusive. */
  window: { from: Date; to: Date };
  /** What is expected on one of the dates; null when nothing is. */
  shiftOn: (date: Date) => EngineShift | null;
  /** The scans of one of the dates, by the rule `computeDay` counts them with; any order in. */
  read: <P extends EnginePunch>(date: Date, punches: readonly P[]) => P[];
  /** Of those, the arrival and the departure the date shows. */
  shows: <P extends EnginePunch>(
    date: Date,
    punches: readonly P[],
  ) => ReturnType<typeof countedPair<P>>;
}

export const scanReaderFor = async (
  employee: EmployeeDoc,
  asked: readonly Date[],
): Promise<ScanReader> => {
  const dates = [...new Map(asked.map((date) => [dateOnlyIso(date), date])).values()];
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
  const windowOf = (date: Date): { from: Date; to: Date } => loadWindowFor(date, shiftOn(date));
  const windows = dates.map(windowOf);

  const read = <P extends EnginePunch>(date: Date, punches: readonly P[]): P[] => {
    const { from, to } = windowOf(date);
    const inWindow = punches.filter((p) => p.at >= from && p.at <= to);
    return punchesOfDate(date, shiftOn(date), inWindow, pairing);
  };

  return {
    window: {
      from: new Date(Math.min(...windows.map((w) => w.from.getTime()))),
      to: new Date(Math.max(...windows.map((w) => w.to.getTime()))),
    },
    shiftOn,
    read,
    shows: (date, punches) => countedPair(read(date, punches), minPunchGapMinutes),
  };
};
