// Who of the ATM board's people is away on the day (docs/12-planning/atm-crew-board.md §8.3, DA-17):
// ONE attendance read and ONE leave read for the whole list through the platform directory (mocked
// here), then the CIT board's own pure decision (`crewAvailabilityFrom`, contracts) — so the two
// boards fade, refuse and keep a person alike. Every id is invented.
import { crewAvailabilityFrom } from '@ecms/contracts';
import { describe, expect, it, vi, beforeEach } from 'vitest';

const ABSENT = '64f2000000000000000000a1';
const ON_LEAVE = '64f2000000000000000000a2';
const PRESENT = '64f2000000000000000000a3';
const ABSENT_ON_LEAVE = '64f2000000000000000000a4';
const DAY = new Date('2026-12-02T00:00:00.000Z');

const directory = vi.hoisted(() => ({
  attendance: vi.fn(),
  leave: vi.fn(),
}));
vi.mock('../../../platform/directory', () => ({
  getDirectoryAttendanceDay: directory.attendance,
  approvedLeaveEmployeeIds: directory.leave,
}));

const { atmCrewAvailabilityOn } = await import('./crew-availability');

beforeEach(() => {
  directory.attendance.mockReset();
  directory.leave.mockReset();
  directory.attendance.mockResolvedValue(
    new Map([
      [ABSENT, { employeeId: ABSENT, status: 'absent', onLeave: false }],
      [PRESENT, { employeeId: PRESENT, status: 'present', onLeave: false }],
      [ABSENT_ON_LEAVE, { employeeId: ABSENT_ON_LEAVE, status: 'absent', onLeave: true }],
    ]),
  );
  directory.leave.mockResolvedValue(new Set([ON_LEAVE]));
});

describe('atmCrewAvailabilityOn', () => {
  it('reads attendance once and leave once for the whole list, each person once', async () => {
    await atmCrewAvailabilityOn([ABSENT, ON_LEAVE, PRESENT, ABSENT], DAY);
    expect(directory.attendance).toHaveBeenCalledTimes(1);
    expect(directory.leave).toHaveBeenCalledTimes(1);
    expect(directory.attendance).toHaveBeenCalledWith([ABSENT, ON_LEAVE, PRESENT], DAY);
    expect(directory.leave).toHaveBeenCalledWith([ABSENT, ON_LEAVE, PRESENT], DAY);
  });

  it('keys only the people away, by the CIT board’s own decision', async () => {
    const away = await atmCrewAvailabilityOn([ABSENT, ON_LEAVE, PRESENT, ABSENT_ON_LEAVE], DAY);
    expect([...away.entries()].sort()).toEqual(
      [
        [ABSENT, crewAvailabilityFrom({ status: 'absent' }, false)],
        [ON_LEAVE, crewAvailabilityFrom(undefined, true)],
        [ABSENT_ON_LEAVE, crewAvailabilityFrom({ status: 'absent' }, false)],
      ].sort(),
    );
    expect(away.get(ABSENT)).toBe('absent');
    expect(away.get(ON_LEAVE)).toBe('onLeave');
    expect(away.has(PRESENT)).toBe(false);
  });

  it('reads nothing for nobody', async () => {
    expect((await atmCrewAvailabilityOn([], DAY)).size).toBe(0);
    expect(directory.attendance).not.toHaveBeenCalled();
    expect(directory.leave).not.toHaveBeenCalled();
  });
});
