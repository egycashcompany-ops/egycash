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
import { type StatusOfficerGroupDoc } from './group.model';

const stubbed = vi.hoisted(() => ({
  groups: [] as unknown[],
  members: { members: [] as unknown[], groupIdsByEmployee: new Map<string, string[]>() },
  days: [] as unknown[],
  /** The login linked to each employee, by employee id — what `loginsOfEmployees` finds. */
  logins: new Map<string, string>(),
  /** The logins that may act now — what `servingLogins` lets through. */
  servingUsers: new Set<string>(),
}));

vi.mock('./group.repository', () => ({
  statusOfficerGroupRepository: { listActive: vi.fn(() => Promise.resolve(stubbed.groups)) },
}));
vi.mock('./members', () => ({
  loadUnitCatalog: vi.fn(() => Promise.resolve({})),
  membersOfAll: vi.fn(() => Promise.resolve(stubbed.members)),
}));
vi.mock('./unsettled', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  unsettledDays: vi.fn(() =>
    Promise.resolve({ days: stubbed.days, noWorkingHours: new Set<string>() }),
  ),
}));
vi.mock('./people', () => ({
  loginsOfEmployees: vi.fn((employeeIds: readonly string[]) =>
    Promise.resolve(
      new Map(
        employeeIds.flatMap((employeeId) => {
          const userId = stubbed.logins.get(employeeId);
          return userId === undefined ? [] : [[employeeId, { _id: userId, employeeId }]];
        }),
      ),
    ),
  ),
  servingLogins: vi.fn((userIds: readonly string[]) =>
    Promise.resolve(
      new Map(
        userIds.flatMap((userId) => {
          if (!stubbed.servingUsers.has(userId)) return [];
          const employeeId = [...stubbed.logins].find(([, login]) => login === userId)?.[0];
          return employeeId === undefined ? [] : [[userId, employeeId]];
        }),
      ),
    ),
  ),
}));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: vi.fn() },
}));
vi.mock('../../../../infrastructure/logging/logger', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const { membersOfAll } = await import('./members');
const { unsettledDays } = await import('./unsettled');
const { loginsOfEmployees, servingLogins } = await import('./people');
const { notificationsService } = await import('../../../../platform/notifications');
const { logger } = await import('../../../../infrastructure/logging/logger');
const { countsPerOfficer, reminderKey, reminderRange, statusOfficerReminderService } =
  await import('./officer-reminder');

const day = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);
const id = (): string => new Types.ObjectId().toHexString();

describe('countsPerOfficer — each officer’s number', () => {
  it('counts a day once for an officer whose two groups both cover the member', () => {
    const counts = countsPerOfficer({
      groups: [
        { id: 'g1', officerEmployeeIds: ['o1'] },
        { id: 'g2', officerEmployeeIds: ['o1'] },
      ],
      groupIdsByEmployee: new Map([['e1', ['g1', 'g2']]]),
      days: [
        { employeeId: 'e1', workDate: '2026-12-10' },
        { employeeId: 'e1', workDate: '2026-12-11' },
      ],
      serving: new Set(['o1']),
    });
    expect(counts).toEqual(new Map([['o1', 2]]));
  });

  it('counts a (member, date) once even when it is given twice', () => {
    const counts = countsPerOfficer({
      groups: [{ id: 'g1', officerEmployeeIds: ['o1'] }],
      groupIdsByEmployee: new Map([['e1', ['g1']]]),
      days: [
        { employeeId: 'e1', workDate: '2026-12-10' },
        { employeeId: 'e1', workDate: '2026-12-10' },
      ],
      serving: new Set(['o1']),
    });
    expect(counts.get('o1')).toBe(1);
  });

  it('leaves out the officer’s own days, which another officer of the group still counts', () => {
    // o1 is an officer of g1 and, as an employee, one of its members too.
    const counts = countsPerOfficer({
      groups: [{ id: 'g1', officerEmployeeIds: ['o1', 'o2'] }],
      groupIdsByEmployee: new Map([
        ['o1', ['g1']],
        ['e2', ['g1']],
      ]),
      days: [
        { employeeId: 'o1', workDate: '2026-12-10' },
        { employeeId: 'e2', workDate: '2026-12-10' },
      ],
      serving: new Set(['o1', 'o2']),
    });
    expect(counts.get('o1')).toBe(1);
    expect(counts.get('o2')).toBe(2);
  });

  it('gives two officers of one group the same count', () => {
    const counts = countsPerOfficer({
      groups: [{ id: 'g1', officerEmployeeIds: ['o1', 'o2'] }],
      groupIdsByEmployee: new Map([['e1', ['g1']]]),
      days: [{ employeeId: 'e1', workDate: '2026-12-10' }],
      serving: new Set(['o1', 'o2']),
    });
    expect(counts).toEqual(
      new Map([
        ['o1', 1],
        ['o2', 1],
      ]),
    );
  });

  it('counts only the members of the officer’s own groups', () => {
    const counts = countsPerOfficer({
      groups: [
        { id: 'g1', officerEmployeeIds: ['o1'] },
        { id: 'g2', officerEmployeeIds: ['o2'] },
      ],
      groupIdsByEmployee: new Map([
        ['e1', ['g1']],
        ['e2', ['g2']],
      ]),
      days: [
        { employeeId: 'e1', workDate: '2026-12-10' },
        { employeeId: 'e2', workDate: '2026-12-10' },
        { employeeId: 'e2', workDate: '2026-12-11' },
      ],
      serving: new Set(['o1', 'o2']),
    });
    expect(counts.get('o1')).toBe(1);
    expect(counts.get('o2')).toBe(2);
  });

  it('keeps a serving officer with nothing waiting at zero, and leaves out one who does not serve', () => {
    const counts = countsPerOfficer({
      groups: [
        { id: 'g1', officerEmployeeIds: ['o1', 'suspended'] },
        { id: 'g2', officerEmployeeIds: ['o2'] },
      ],
      groupIdsByEmployee: new Map([['e1', ['g1']]]),
      days: [{ employeeId: 'e1', workDate: '2026-12-10' }],
      serving: new Set(['o1', 'o2']),
    });
    expect(counts).toEqual(
      new Map([
        ['o1', 1],
        ['o2', 0],
      ]),
    );
    expect(counts.has('suspended')).toBe(false);
  });

  it('reads the ids whatever their case, as the serving check answers them lower-case', () => {
    const officer = 'AbC123';
    const counts = countsPerOfficer({
      groups: [{ id: 'g1', officerEmployeeIds: [officer] }],
      groupIdsByEmployee: new Map([['e1', ['g1']]]),
      days: [{ employeeId: 'e1', workDate: '2026-12-10' }],
      serving: new Set([officer.toLowerCase()]),
    });
    expect(counts.get(officer.toLowerCase())).toBe(1);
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

  const group = (officers: Officer[]): StatusOfficerGroupDoc =>
    ({
      _id: new Types.ObjectId(),
      officerEmployeeIds: officers.map((o) => new Types.ObjectId(o.employeeId)),
    }) as unknown as StatusOfficerGroupDoc;

  const member = (employeeId: string = id()): EmployeeDoc =>
    ({
      _id: new Types.ObjectId(employeeId),
      code: `E${String(Math.random()).slice(2, 8)}`,
    }) as unknown as EmployeeDoc;

  /**
   * Members of the groups given, with one unsettled day each per date; the officers given a login,
   * and those of them who may act now.
   */
  const arrange = (
    groups: StatusOfficerGroupDoc[],
    rows: { member: EmployeeDoc; groups: StatusOfficerGroupDoc[]; dates: string[] }[],
    people: { withLogin: Officer[]; serving: Officer[] },
  ): void => {
    stubbed.groups = groups;
    stubbed.members = {
      members: rows.map((row) => row.member),
      groupIdsByEmployee: new Map(
        rows.map((row) => [String(row.member._id), row.groups.map((g) => String(g._id))]),
      ),
    };
    stubbed.days = rows.flatMap((row) =>
      row.dates.map((date) => ({
        employee: row.member,
        workDate: day(date),
        status: 'noRecord',
        expectation: null,
      })),
    );
    stubbed.logins = new Map(people.withLogin.map((o) => [o.employeeId, o.userId]));
    stubbed.servingUsers = new Set(people.serving.map((o) => o.userId));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    stubbed.groups = [];
    stubbed.days = [];
    stubbed.logins = new Map();
    stubbed.servingUsers = new Set();
    notify.mockImplementation(() => Promise.resolve([{}] as never));
  });

  it('does nothing when no group is active', async () => {
    const run = await statusOfficerReminderService.remindAll({ now: NOW });
    expect(run).toEqual({ counted: 0, notified: 0, failed: 0 });
    expect(membersOfAll).not.toHaveBeenCalled();
    expect(unsettledDays).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('reads the unsettled days once, over every member, from the listing start to yesterday', async () => {
    const [o1, o2] = [officer(), officer()];
    const g1 = group([o1]);
    const g2 = group([o1, o2]);
    arrange(
      [g1, g2],
      [
        { member: member(), groups: [g1], dates: ['2026-12-10'] },
        { member: member(), groups: [g2], dates: ['2026-12-11'] },
      ],
      { withLogin: [o1, o2], serving: [o1, o2] },
    );
    await statusOfficerReminderService.remindAll({ now: NOW });

    expect(membersOfAll).toHaveBeenCalledTimes(1);
    expect(unsettledDays).toHaveBeenCalledTimes(1);
    const [members, range, options] = vi.mocked(unsettledDays).mock.calls[0] ?? [];
    expect(members).toHaveLength(2);
    expect(range).toEqual({ from: day('2026-11-01'), to: day('2026-12-13') });
    expect(options).toEqual({ now: NOW });
    // The serving check: one batch over the distinct officers' logins.
    expect(loginsOfEmployees).toHaveBeenCalledTimes(1);
    expect([...(vi.mocked(loginsOfEmployees).mock.calls[0]?.[0] ?? [])].sort()).toEqual(
      [o1.employeeId, o2.employeeId].sort(),
    );
    expect(servingLogins).toHaveBeenCalledTimes(1);
    expect([...(vi.mocked(servingLogins).mock.calls[0]?.[0] ?? [])].sort()).toEqual(
      [o1.userId, o2.userId].sort(),
    );
  });

  it('sends one notice per officer with days waiting, to their login, linking their page, under the day’s key', async () => {
    const [o1, o2] = [officer(), officer()];
    const g1 = group([o1, o2]);
    arrange([g1], [{ member: member(), groups: [g1], dates: ['2026-12-12', '2026-12-13'] }], {
      withLogin: [o1, o2],
      serving: [o1, o2],
    });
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

  it('sends nothing to an officer with no days waiting, one who does not serve, or one with no login', async () => {
    const [busy, idle, suspended, noLogin] = [officer(), officer(), officer(), officer()];
    const g1 = group([busy, suspended, noLogin]);
    const g2 = group([idle]);
    arrange([g1, g2], [{ member: member(), groups: [g1], dates: ['2026-12-12'] }], {
      withLogin: [busy, idle, suspended],
      serving: [busy, idle],
    });
    const run = await statusOfficerReminderService.remindAll({ now: NOW });

    expect(run).toEqual({ counted: 2, notified: 1, failed: 0 });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]?.[0].to).toEqual({ userIds: [busy.userId] });
  });

  it('does not count an officer’s own days', async () => {
    const self = officer();
    const g1 = group([self]);
    arrange([g1], [{ member: member(self.employeeId), groups: [g1], dates: ['2026-12-12'] }], {
      withLogin: [self],
      serving: [self],
    });
    const run = await statusOfficerReminderService.remindAll({ now: NOW });

    expect(run).toEqual({ counted: 1, notified: 0, failed: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it('logs one officer’s failure and still tells the next', async () => {
    const [first, second] = [officer(), officer()];
    const g1 = group([first, second]);
    arrange([g1], [{ member: member(), groups: [g1], dates: ['2026-12-12'] }], {
      withLogin: [first, second],
      serving: [first, second],
    });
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
