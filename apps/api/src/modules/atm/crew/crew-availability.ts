// Who of the ATM board's people is away on the day — absent, or on leave (docs/12-planning/
// atm-crew-board.md §8.3, DA-17).
//
// The pool fades such a person, a drop refuses him, and the save refuses him only where he is newly
// placed — a seat held before the absence stays: the CIT board's rule (`crewAvailabilityOn`,
// operations/crew/crew-requirements.service.ts), through the SAME pure decision, so the two boards
// decide alike. Absence and leave are not a catalog, so they do not cross the Operations boundary:
// they are read here from the platform directory, ONE attendance read and ONE leave read for the
// whole list — never a read per person.
import { crewAvailabilityFrom, type OperationsCrewAvailability } from '@ecms/contracts';
import { approvedLeaveEmployeeIds, getDirectoryAttendanceDay } from '../../../platform/directory';

/** Who of these people is away on `day` (UTC midnight of the Cairo day) — only the away are keys. */
export const atmCrewAvailabilityOn = async (
  employeeIds: readonly string[],
  day: Date,
): Promise<Map<string, OperationsCrewAvailability>> => {
  const ids = [...new Set(employeeIds)];
  const away = new Map<string, OperationsCrewAvailability>();
  if (ids.length === 0) return away;
  const [records, onLeave] = await Promise.all([
    getDirectoryAttendanceDay(ids, day),
    approvedLeaveEmployeeIds(ids, day),
  ]);
  for (const employeeId of ids) {
    const availability = crewAvailabilityFrom(records.get(employeeId), onLeave.has(employeeId));
    if (availability !== null) away.set(employeeId, availability);
  }
  return away;
};
