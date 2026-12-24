// The status officer's morning count (design §4.7): how each officer's number is made, the key
// that keeps it to one notice a day, the days it covers, and that one officer's failure does not
// silence the rest.
//
// An officer is an EMPLOYEE, counted as one, and told through the login linked to them. The reads
// are stubbed: what is pinned here is the arithmetic and the order of the run. The integration
// suite drives the same task against real groups, logins, days and notifications.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';

const stubbed = vi.hoisted(() => ({
  /** Who may settle each employee's days, by employee id. */
  officers: new Map<string, string[]>(),
  /** Everybody with the page, whether or not any day waits for them. */
  everybody: new Set<string>(),
  /** The active login of each officer, by employee id. */
  logins: new Map<string, string>(),
  members: [] as unknown[],
  days: [] as unknown[],
}));

vi.mock('./settlers.load', () => ({
  loadSettlers: vi.fn(() =>
    Promise.resolve({
      groups: [],
      settlers: {
        of: (employeeId: string) => {
          const officers = stubbed.officers.get(employeeId) ?? [];
          return { by: officers.length === 0 ? 'nobody' : 'group', officers };
        },
        everybody: () => stubbed.everybody,
      },
      reporting: {
        company: {
          loginOf: (employeeId: string) => stubbed.logins.get(employeeId) ?? null,
          snapshot: { people: [...stubbed.officers.keys(), 'uncovered'].map((id) => ({ id })) },
        },
      },
    }),
  ),
}));
vi.mock('../../employee-management/employees', () => ({
  employeeRepository: { findByIdsSystem: vi.fn(() => Promise.resolve(stubbed.members)) },
}));
vi.mock('./unsettled', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  unsettledDays: vi.fn(() =>
    Promise.resolve({ days: stubbed.days, noWorkingHours: new Set<string>() }),
  ),
}));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: vi.fn() },
}));
vi.mock('../../../../infrastructure/logging/logger', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const { employeeRepository } = await import('../../employee-management/employees');
const { loadSettlers } = await import('./settlers.load');
const { unsettledDays } = await import('./unsettled');
const { notificationsService } = await import('../../../../platform/notifications');
const { logger } = await import('../../../../infrastructure/logging/logger');
const { countsPerOfficer, reminderKey, reminderRange, statusOfficerReminderService } =
  await import('./officer-reminder');

const day = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);
const id = (): string => new Types.ObjectId().toHexString();

describe('countsPerOfficer — each officer’s number', () => {
  const officersOf = (employeeId: string): string[] =>
    ({ e1: ['o1', 'o2'], e2: ['o2'] })[employeeId] ?? [];

  it('counts a day for each of the people who may settle it', () => {
    const counts = countsPerOfficer(
      [
        { employeeId: 'e1', workDate: '2026-12-10' },
        { employeeId: 'e2', workDate: '2026-12-10' },
        { employeeId: 'e2', workDate: '2026-12-11' },
      ],
      officersOf,
    );
    expect(counts).toEqual(
      new Map([
        ['o1', 1],
        ['o2', 3],
      ]),
    );
  });

  it('counts an (employee, date) once even when it is given twice, and nobody’s for nobody', () => {
    const day = { employeeId: 'e1', workDate: '2026-12-10' };
    expect(countsPerOfficer([day, day], officersOf).get('o1')).toBe(1);
    expect(countsPerOfficer([{ ...day, employeeId: 'e3' }], officersOf).size).toBe(0);
  });
});

describe('the key and the range', () => {
  it('keys a notice by the template, the login it goes to and the Cairo date', () => {
    expect(reminderKey('u1', day('2026-12-13'))).toBe(
      'hr.attendance.statusOfficerDaysWaiting:u1:2026-12-13',
    );
  });

  it('covers the listing range up to yesterday: today’s shifts may not have ended', () => {
    expect(reminderRange(day('2026-12-14'))).toEqual({
      from: day('2026-11-01'),
      to: day('2026-12-13'),
    });
    // On the 1st, yesterday closes the previous month, which the range still opens on.
    expect(reminderRange(day('2027-01-01'))).toEqual({
      from: day('2026-12-01'),
      to: day('2026-12-31'),
    });
  });
});

describe('remindAll — one run', () => {
  // 10:00 in Cairo on 14 December: the Cairo date is the 14th.
  const NOW = new Date('2026-12-14T08:00:00.000Z');
  const notify = vi.mocked(notificationsService.notify);

  /** An officer: their employee id, and the login linked to them. */
  interface Officer {
    employeeId: string;
    userId: string;
  }
  const officer = (): Officer => ({ employeeId: id(), userId: id() });

  const member = (employeeId: string = id()): EmployeeDoc =>
    ({
      _id: new Types.ObjectId(employeeId),
      code: `E${String(Math.random()).slice(2, 8)}`,
    }) as unknown as EmployeeDoc;

  /** Employees with one unsettled day per date, each with the officers who may settle it. */
  const arrange = (
    rows: { member: EmployeeDoc; officers: Officer[]; dates: string[] }[],
    idle: Officer[] = [],
  ): void => {
    const officers = [...rows.flatMap((row) => row.officers), ...idle];
    stubbed.officers = new Map(
      rows.map((row) => [String(row.member._id), row.officers.map((o) => o.employeeId)]),
    );
    stubbed.everybody = new Set(officers.map((o) => o.employeeId));
    stubbed.logins = new Map(officers.map((o) => [o.employeeId, o.userId]));
    stubbed.members = rows.map((row) => row.member);
    stubbed.days = rows.flatMap((row) =>
      row.dates.map((date) => ({
        employee: row.member,
        workDate: day(date),
        status: 'noRecord',
        expectation: null,
      })),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    arrange([]);
    notify.mockImplementation(() => Promise.resolve([{}] as never));
  });

  it('does nothing when nobody has days to settle', async () => {
    const run = await statusOfficerReminderService.remindAll({ now: NOW });
    expect(run).toEqual({ counted: 0, notified: 0, failed: 0 });
    expect(unsettledDays).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('reads the unsettled days once, over everybody somebody answers for, to yesterday', async () => {
    const [o1, o2] = [officer(), officer()];
    const [e1, e2] = [member(), member()];
    arrange([
      { member: e1, officers: [o1], dates: ['2026-12-10'] },
      { member: e2, officers: [o1, o2], dates: ['2026-12-11'] },
    ]);
    await statusOfficerReminderService.remindAll({ now: NOW });

    expect(loadSettlers).toHaveBeenCalledTimes(1);
    // Not the one nobody answers for: their days would be read for nobody.
    expect(employeeRepository.findByIdsSystem).toHaveBeenCalledWith([
      String(e1._id),
      String(e2._id),
    ]);
    expect(unsettledDays).toHaveBeenCalledTimes(1);
    const [members, range, options] = vi.mocked(unsettledDays).mock.calls[0] ?? [];
    expect(members).toHaveLength(2);
    expect(range).toEqual({ from: day('2026-11-01'), to: day('2026-12-13') });
    expect(options).toEqual({ now: NOW });
  });

  it('sends one notice per officer with days waiting, to their login, linking their page, under the day’s key', async () => {
    const [o1, o2] = [officer(), officer()];
    arrange([{ member: member(), officers: [o1, o2], dates: ['2026-12-12', '2026-12-13'] }]);
    const run = await statusOfficerReminderService.remindAll({ now: NOW });

    expect(run).toEqual({ counted: 2, notified: 2, failed: 0 });
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledWith(
      {
        template: 'hr.attendance.statusOfficerDaysWaiting',
        to: { userIds: [o1.userId] },
        data: { count: '2' },
        entityRef: {
          moduleId: 'hr',
          entityType: 'attendanceStatusDecisions',
          entityId: o1.employeeId,
        },
      },
      { idempotencyKey: `hr.attendance.statusOfficerDaysWaiting:${o1.userId}:2026-12-14` },
    );
  });

  it('sends nothing to an officer with no days waiting', async () => {
    const [busy, idle] = [officer(), officer()];
    arrange([{ member: member(), officers: [busy], dates: ['2026-12-12'] }], [idle]);
    const run = await statusOfficerReminderService.remindAll({ now: NOW });

    expect(run).toEqual({ counted: 2, notified: 1, failed: 0 });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]?.[0].to).toEqual({ userIds: [busy.userId] });
  });

  it('logs one officer’s failure and still tells the next', async () => {
    const [first, second] = [officer(), officer()];
    arrange([{ member: member(), officers: [first, second], dates: ['2026-12-12'] }]);
    notify.mockImplementationOnce(() => Promise.reject(new Error('template missing')));
    const run = await statusOfficerReminderService.remindAll({ now: NOW });

    expect(run).toEqual({ counted: 2, notified: 1, failed: 1 });
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls[1]?.[0].to).toEqual({ userIds: [second.userId] });
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logger.error).mock.calls[0]?.[0]).toMatchObject({
      officerEmployeeId: first.employeeId,
      userId: first.userId,
    });
    expect(logger.info).toHaveBeenCalledWith(
      { counted: 2, notified: 1, failed: 1 },
      'status officers: morning reminder done',
    );
  });
});
