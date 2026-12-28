import { describe, expect, it } from 'vitest';
import type { AttendancePunchSource, AttendanceSheetRowDto } from '@ecms/contracts';
import {
  arrivalSlots,
  arrivedLateMinutes,
  completedShift,
  countMethods,
  filterSheetRows,
  minutesLate,
  placesOf,
  shiftStartsOf,
} from './sheet-filter';

const row = (
  employeeCode: string,
  status: AttendanceSheetRowDto['status'],
  arrivedLateMinutes: number | null = null,
  completedShift = false,
): AttendanceSheetRowDto =>
  ({
    employeeCode,
    status,
    arrivedLateMinutes,
    completedShift,
  }) as unknown as AttendanceSheetRowDto;
const codes = (rows: readonly AttendanceSheetRowDto[]): string[] => rows.map((r) => r.employeeCode);

const DAY = [
  row('closed-late', 'late'),
  row('open-late', 'checkedIn', 68),
  row('open-on-time', 'checkedIn', 0),
  row('open-no-hours', 'checkedIn', null),
  row('stayed-on', 'present', 20, true),
  row('absent', 'absent'),
];

describe('who came late', () => {
  it('finds the late among the open days, beside the days already judged late', () => {
    const late = filterSheetRows(DAY, { status: ['late', 'checkedIn'], arrival: 'late' });
    expect(codes(late)).toEqual(['closed-late', 'open-late']);
  });

  it('keeps apart somebody late who completed the shift', () => {
    const came = { status: ['present', 'late', 'checkedIn'] as const };
    expect(codes(filterSheetRows(DAY, { ...came, arrival: 'lateDone' }))).toEqual(['stayed-on']);
    expect(codes(filterSheetRows(DAY, { ...came, arrival: 'late' }))).not.toContain('stayed-on');
    expect(codes(filterSheetRows(DAY, { ...came, arrival: 'onTime' }))).not.toContain('stayed-on');
  });

  it('leaves the rest to the other answer, so nobody is in both or in neither', () => {
    const onTime = filterSheetRows(DAY, { status: ['checkedIn'], arrival: 'onTime' });
    expect(codes(onTime)).toEqual(['open-on-time', 'open-no-hours']);
  });

  it('finds everybody late, whatever they made up, when asked for any of them', () => {
    const everyone = codes(filterSheetRows(DAY, { arrival: 'anyLate' }));
    expect(everyone).toEqual(expect.arrayContaining(['closed-late', 'open-late', 'stayed-on']));
    expect(everyone).toHaveLength(
      codes(filterSheetRows(DAY, { arrival: 'late' })).length +
        codes(filterSheetRows(DAY, { arrival: 'lateDone' })).length,
    );
  });

  it('changes nothing when it is not asked', () => {
    expect(filterSheetRows(DAY, {})).toHaveLength(DAY.length);
    expect(codes(filterSheetRows(DAY, { status: ['absent'] }))).toEqual(['absent']);
  });
});

describe('a completed shift', () => {
  // In at 9:20 for a day of eight hours, and out at 5:20.
  const at = (time: string): Date => new Date(`2026-12-22T${time}Z`);
  const worked = (workedMinutes: number | null) => ({
    workedMinutes,
    shortfallMinutes: workedMinutes === null ? null : Math.max(0, 480 - workedMinutes),
  });
  it('is one whose hours were worked, whenever they began', () => {
    expect(completedShift(at('07:20:00'), at('15:20:00'), worked(480))).toBe(true);
    expect(completedShift(at('07:20:00'), at('15:00:00'), worked(460))).toBe(false);
    expect(completedShift(at('07:20:00'), null, worked(null))).toBe(false);
  });
  it('goes by the minutes on the clock, not by the seconds under them', () => {
    expect(completedShift(at('07:20:40'), at('15:20:10'), worked(479))).toBe(true);
    expect(completedShift(at('07:20:40'), at('15:19:50'), worked(479))).toBe(false);
  });
});

describe('the hours people start at', () => {
  const [east, north] = [
    { ar: 'فرع الشرق', en: 'East branch' },
    { ar: 'فرع الشمال', en: 'North branch' },
  ];
  it('are each told once, earliest first, with whose they are', () => {
    const [guards, desk] = [
      { ar: 'الأمن', en: 'Security' },
      { ar: 'المكتب', en: 'Desk' },
    ];
    expect(
      shiftStartsOf([
        { at: 1320, department: guards, branch: east },
        { at: 540, department: desk, branch: east },
        { at: 1320, department: guards, branch: north },
        { at: 540, department: null, branch: null },
      ]),
    ).toEqual([
      { at: 540, departments: [{ name: desk, branches: null }] },
      { at: 1320, departments: [{ name: guards, branches: null }] },
    ]);
  });

  it('name the branches of a department that starts at another hour elsewhere', () => {
    const vaults = { ar: 'الخزائن', en: 'Vaults' };
    expect(
      shiftStartsOf([
        { at: 480, department: vaults, branch: east },
        { at: 480, department: vaults, branch: east },
        { at: 540, department: vaults, branch: north },
      ]),
    ).toEqual([
      { at: 480, departments: [{ name: vaults, branches: [east] }] },
      { at: 540, departments: [{ name: vaults, branches: [north] }] },
    ]);
  });
});

describe('minutes late', () => {
  const at = (time: string): Date => new Date(`2026-12-22T${time}:00Z`);
  it('counts from the hour due, and only past the grace', () => {
    expect(minutesLate(at('08:08'), at('07:00'), 15)).toBe(68);
    expect(minutesLate(at('07:15'), at('07:00'), 15)).toBe(0);
    expect(minutesLate(at('06:40'), at('07:00'), 0)).toBe(0);
  });

  it('are of anybody who came to set hours, and of nobody else', () => {
    const due = { start: at('07:00'), shift: { graceInMinutes: 0 } };
    expect(arrivedLateMinutes('present', at('07:40'), due)).toBe(40);
    expect(arrivedLateMinutes('checkedIn', at('06:50'), due)).toBe(0);
    expect(arrivedLateMinutes('noSchedule', at('07:40'), null)).toBeNull();
    expect(arrivedLateMinutes('onLeave', at('07:40'), due)).toBeNull();
    expect(arrivedLateMinutes('absent', null, due)).toBeNull();
  });
});

describe('how people checked in', () => {
  const by = (
    code: string,
    arrival: AttendancePunchSource | null,
    departure: AttendancePunchSource | null = null,
  ): AttendanceSheetRowDto =>
    ({
      employeeCode: code,
      status: 'present',
      arrivalBy: arrival === null ? null : { source: arrival, area: null },
      departureBy: departure === null ? null : { source: departure, area: null },
    }) as unknown as AttendanceSheetRowDto;
  const rows = [
    by('finger', 'device', 'mobile'),
    by('phone', 'mobile', 'device'),
    by('left-by-phone', null, 'mobile'),
    by('typed-by-hr', 'manual', 'device'),
    by('nobody', null),
  ];

  it('goes by the arrival, or by the departure where there is no arrival', () => {
    expect(codes(filterSheetRows(rows, { method: 'phone' }))).toEqual(['phone', 'left-by-phone']);
    expect(codes(filterSheetRows(rows, { method: 'fingerprint' }))).toEqual(['finger']);
  });

  it('counts nobody twice, and a time HR typed in under neither', () => {
    expect(countMethods(rows)).toEqual({ fingerprint: 1, phone: 2 });
  });
});

describe('where the people asked for are', () => {
  const at = (branchId: string, department: string, status: AttendanceSheetRowDto['status']) =>
    ({
      status,
      branchId,
      employeeBranch: { ar: branchId, en: branchId },
      employeeDepartment: { ar: department, en: department },
    }) as unknown as AttendanceSheetRowDto;
  const north = [at('north', 'ops', 'absent'), at('north', 'vault', 'present')];
  const south = [at('south', 'ops', 'absent'), at('south', 'ops', 'absent')];
  const absent = (rows: AttendanceSheetRowDto[]) => filterSheetRows(rows, { status: ['absent'] });
  const brief = (rows: AttendanceSheetRowDto[]) =>
    placesOf(absent(rows), rows).map((p) => [p.branchId, p.name.en, p.count, p.total]);

  it('says how many in each branch, out of everybody there, the most first', () => {
    expect(brief([...north, ...south])).toEqual([
      ['south', 'south', 2, 2],
      ['north', 'north', 1, 2],
    ]);
  });

  it('says it by department inside one branch, and leaves out a place with none', () => {
    expect(brief(north)).toEqual([[null, 'ops', 1, 1]]);
  });
});

describe('when people came', () => {
  // Cairo is two hours ahead of UTC in December.
  const came = (
    code: string,
    utc: string | null,
    status: AttendanceSheetRowDto['status'] = 'present',
  ): AttendanceSheetRowDto =>
    ({
      ...row(code, status),
      day: utc === null ? null : { firstInAt: `2026-12-22T${utc}:00.000Z` },
    }) as unknown as AttendanceSheetRowDto;
  const rows = [
    came('a', '06:55'),
    came('b', '06:59', 'late'),
    came('c', '07:00', 'late'),
    came('d', null, 'absent'),
  ];

  it('counts each into the five minutes they came in, the late among them', () => {
    expect(arrivalSlots(rows)).toEqual([
      { slot: 535, count: 2, late: 1, lateDone: 0 },
      { slot: 540, count: 1, late: 1, lateDone: 0 },
    ]);
  });

  it('narrows to a stretch of time: its first minute is in, its last is not', () => {
    expect(codes(filterSheetRows(rows, { cameFrom: 535, cameTo: 540 }))).toEqual(['a', 'b']);
    expect(codes(filterSheetRows(rows, { cameFrom: 540, cameTo: 545 }))).toEqual(['c']);
  });
});
