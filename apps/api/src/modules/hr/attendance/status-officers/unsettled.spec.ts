// The unsettled days (design §4.3): which stored row settles a day, how the live check is batched,
// which decisions answer for a day (a revoke does not), and that no day exists outside employment.
//
// The reads are stubbed rather than driven through a database: what is pinned here is the ORDER
// of the work — the cheap reads shrink what the live check loads — and the rule each step applies.
// The integration suite drives the same function against real rows.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AttendanceDayStatus } from '@ecms/contracts';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';

const stubbed = vi.hoisted(() => ({
  storedRows: [] as unknown[],
  decisionRows: [] as unknown[],
  leaveRows: [] as unknown[],
  queries: { days: [] as unknown[], decisions: [] as unknown[], leaves: [] as unknown[] },
  workingTimes: true,
}));

/** A `find()` chain that answers `rows` whatever is asked of it. */
const chainOf = (rows: () => unknown[]) => {
  const chain = {
    select: () => chain,
    lean: () => chain,
    exec: () => Promise.resolve(rows()),
  };
  return chain;
};

vi.mock('../day-records', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  AttendanceDayModel: {
    find: (filter: unknown) => {
      stubbed.queries.days.push(filter);
      return chainOf(() => stubbed.storedRows);
    },
  },
  deriveDay: vi.fn(),
  expectationsForDate: vi.fn(),
  workingTimesEnabled: () => Promise.resolve(stubbed.workingTimes),
}));
vi.mock('../day-records/day-inputs', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadDayInputs: vi.fn(),
}));
vi.mock('../decisions/decision.model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  AttendanceDecisionModel: {
    find: (filter: unknown) => {
      stubbed.queries.decisions.push(filter);
      return chainOf(() => stubbed.decisionRows);
    },
  },
}));
vi.mock('../../leave-management/leave-requests', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  LeaveRequestModel: {
    find: (filter: unknown) => {
      stubbed.queries.leaves.push(filter);
      return chainOf(() => stubbed.leaveRows);
    },
  },
}));

const { deriveDay, expectationsForDate } = await import('../day-records');
const { loadDayInputs } = await import('../day-records/day-inputs');
const {
  DENSE_DATE_CANDIDATES,
  employedPairs,
  liveCheckBatches,
  settlingDecisionQuery,
  storedRowSettles,
  unsettledDays,
} = await import('./unsettled');

const day = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);
const ymd = (date: Date): string => date.toISOString().slice(0, 10);

const employee = (
  code: string,
  periods: { hiredAt: string; exitedAt: string | null }[] = [
    { hiredAt: '2020-01-01', exitedAt: null },
  ],
): EmployeeDoc =>
  ({
    _id: new Types.ObjectId(),
    code,
    employmentPeriods: periods.map((p) => ({
      hiredAt: day(p.hiredAt),
      exitedAt: p.exitedAt === null ? null : day(p.exitedAt),
    })),
    employment: {
      startDate: day(periods[0]?.hiredAt ?? '2020-01-01'),
      branchId: new Types.ObjectId(),
      departmentId: new Types.ObjectId(),
    },
  }) as unknown as EmployeeDoc;

describe('storedRowSettles — step 2', () => {
  const row = (status: AttendanceDayStatus, frozenAt: Date | null = null) => ({ status, frozenAt });

  it('keeps a day with no stored row — the nightly compute may have missed it', () => {
    expect(storedRowSettles(null)).toBe(false);
  });

  it('keeps the statuses the sheet re-derives, and noRecord', () => {
    for (const status of ['pending', 'absent', 'dayOff', 'noRecord'] as const) {
      expect(storedRowSettles(row(status)), status).toBe(false);
    }
  });

  it('drops every concluded status', () => {
    for (const status of [
      'checkedIn',
      'present',
      'late',
      'onLeave',
      'holiday',
      'weekend',
      'noSchedule',
      'mission',
      'substituteDay',
      'other',
    ] as const) {
      expect(storedRowSettles(row(status)), status).toBe(true);
    }
  });

  it('while working times are off, keeps what only a recompute has not caught up with', () => {
    // «انصراف فقط» of a night’s morning, and «لا يوجد جدول»: the sheet reads both live.
    for (const status of ['checkedOut', 'noSchedule'] as const) {
      expect(storedRowSettles(row(status), false), status).toBe(false);
      expect(storedRowSettles(row(status), true), status).toBe(true);
      expect(storedRowSettles(row(status, new Date()), false), status).toBe(true);
    }
    for (const status of ['checkedIn', 'present', 'late', 'onLeave', 'mission'] as const) {
      expect(storedRowSettles(row(status), false), status).toBe(true);
    }
  });

  it('drops a frozen day whatever it says', () => {
    expect(storedRowSettles(row('noRecord', new Date()))).toBe(true);
    expect(storedRowSettles(row('absent', new Date()))).toBe(true);
  });
});

describe('settlingDecisionQuery — rule 2', () => {
  it('counts a decision in force or waiting for HR, and never a revoke', () => {
    const ids = [new Types.ObjectId()];
    const dates = [day('2026-12-10')];
    expect(settlingDecisionQuery(ids, dates)).toEqual({
      employeeId: { $in: ids },
      workDate: { $in: dates },
      status: { $in: ['applied', 'pendingHr'] },
      type: { $ne: 'revoke' },
      isDeleted: false,
    });
  });
});

describe('employedPairs — step 1', () => {
  it('produces no day before the hire or after the exit', () => {
    const left = employee('001', [{ hiredAt: '2026-12-03', exitedAt: '2026-12-05' }]);
    const pairs = employedPairs([left], day('2026-12-01'), day('2026-12-07'));
    expect(pairs.map((pair) => ymd(pair.workDate))).toEqual([
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
  });

  it('follows a rehire across the gap', () => {
    const back = employee('002', [
      { hiredAt: '2026-01-01', exitedAt: '2026-12-02' },
      { hiredAt: '2026-12-05', exitedAt: null },
    ]);
    const pairs = employedPairs([back], day('2026-12-01'), day('2026-12-06'));
    expect(pairs.map((pair) => ymd(pair.workDate))).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-05',
      '2026-12-06',
    ]);
  });
});

describe('liveCheckBatches — step 4', () => {
  const today = day('2026-12-14');
  const on = (date: string, count: number) =>
    Array.from({ length: count }, (_, index) => ({ workDate: day(date), index }));

  it('keeps today in a batch of its own', () => {
    const batches = liveCheckBatches([...on('2026-12-14', 3), ...on('2026-12-02', 2)], today);
    expect(batches.map((b) => [ymd(b.from), ymd(b.to), b.candidates.length])).toEqual([
      ['2026-12-14', '2026-12-14', 3],
      ['2026-12-02', '2026-12-02', 2],
    ]);
  });

  it('gives a dense past date its own batch, and spans the sparse rest from earliest to latest', () => {
    const batches = liveCheckBatches(
      [
        ...on('2026-12-09', 4),
        ...on('2026-12-08', DENSE_DATE_CANDIDATES + 1),
        ...on('2026-11-03', 1),
        ...on('2026-12-11', DENSE_DATE_CANDIDATES),
      ],
      today,
    );
    expect(batches.map((b) => [ymd(b.from), ymd(b.to), b.candidates.length])).toEqual([
      ['2026-12-08', '2026-12-08', DENSE_DATE_CANDIDATES + 1],
      ['2026-11-03', '2026-12-11', 4 + 1 + DENSE_DATE_CANDIDATES],
    ]);
  });

  it('makes no batch for nothing', () => {
    expect(liveCheckBatches([], today)).toEqual([]);
  });
});

describe('unsettledDays — the order of the work', () => {
  // Cairo noon on Monday 14 December 2026.
  const now = new Date('2026-12-14T10:00:00.000Z');
  const a = employee('001');
  const b = employee('002');
  const c = employee('003', [{ hiredAt: '2026-12-12', exitedAt: null }]);
  const key = (who: EmployeeDoc, date: string) => `${who.code}:${date}`;

  /** What the live derivation says about each candidate it is asked about. */
  let derived: Map<string, AttendanceDayStatus>;

  beforeEach(() => {
    stubbed.queries.days = [];
    stubbed.queries.decisions = [];
    stubbed.queries.leaves = [];
    stubbed.storedRows = [
      { employeeId: a._id, workDate: day('2026-12-10'), status: 'checkedIn', frozenAt: null },
      { employeeId: a._id, workDate: day('2026-12-11'), status: 'noRecord', frozenAt: new Date() },
      { employeeId: a._id, workDate: day('2026-12-12'), status: 'noRecord', frozenAt: null },
      { employeeId: b._id, workDate: day('2026-12-10'), status: 'absent', frozenAt: null },
      { employeeId: b._id, workDate: day('2026-12-11'), status: 'onLeave', frozenAt: null },
    ];
    // An outcome already recorded for A on the 13th; a leave of B's waiting from the 12th to the 13th.
    stubbed.decisionRows = [{ employeeId: a._id, workDate: day('2026-12-13') }];
    stubbed.leaveRows = [
      { employeeId: b._id, startDate: day('2026-12-12'), endDate: day('2026-12-13') },
    ];
    derived = new Map<string, AttendanceDayStatus>([
      [key(a, '2026-12-12'), 'noRecord'],
      [key(a, '2026-12-14'), 'pending'], // the shift is not over
      [key(b, '2026-12-10'), 'checkedIn'], // a punch arrived after the nightly compute
      [key(b, '2026-12-14'), 'noRecord'],
      [key(c, '2026-12-12'), 'absent'], // no row: an inferred absence shows as «لا يوجد تسجيل»
      [key(c, '2026-12-13'), 'weekend'],
      [key(c, '2026-12-14'), 'absent'],
    ]);
    vi.mocked(loadDayInputs).mockReset();
    vi.mocked(loadDayInputs).mockImplementation(async () => ({
      workingTimes: stubbed.workingTimes,
      assemble: (who, workDate) =>
        ({
          input: { key: key(who, ymd(workDate)) },
          expectation: null,
          punches: [],
        }) as never,
    }));
    vi.mocked(deriveDay).mockReset();
    vi.mocked(deriveDay).mockImplementation(
      (input) =>
        ({
          status: derived.get((input as unknown as { key: string }).key) ?? 'checkedIn',
        }) as never,
    );
    vi.mocked(expectationsForDate).mockReset();
    vi.mocked(expectationsForDate).mockImplementation(
      async (subjects) =>
        new Map(subjects.map((s) => [s.id, s.id === String(a._id) ? null : ({} as never)])),
    );
  });

  it('settles by the stored row, then by decisions and pending leaves, then checks the rest live', async () => {
    const result = await unsettledDays(
      [a, b, c],
      { from: day('2026-12-10'), to: day('2026-12-14') },
      { now },
    );

    // Newest first, then by code; everything else was settled at one step or another.
    expect(result.days.map((d) => [ymd(d.workDate), d.employee.code, d.status])).toEqual([
      ['2026-12-14', '002', 'noRecord'],
      ['2026-12-14', '003', 'noRecord'],
      ['2026-12-12', '001', 'noRecord'],
      ['2026-12-12', '003', 'noRecord'],
    ]);

    // Only what survived the cheap reads reached the live derivation: not A's frozen 11th or
    // punched 10th, not A's decided 13th, not B's leave-pending 12th and 13th, not B's 11th on leave.
    const asked = vi
      .mocked(deriveDay)
      .mock.calls.map(([input]) => (input as unknown as { key: string }).key)
      .sort();
    expect(asked).toEqual(
      [
        key(a, '2026-12-12'),
        key(a, '2026-12-14'),
        key(b, '2026-12-10'),
        key(b, '2026-12-14'),
        key(c, '2026-12-12'),
        key(c, '2026-12-13'),
        key(c, '2026-12-14'),
      ].sort(),
    );

    // Two live batches: today alone, then the sparse past from its earliest to its latest date.
    const batches = vi
      .mocked(loadDayInputs)
      .mock.calls.map(([employees, from, to]) => [
        employees.map((e) => e.code).sort(),
        ymd(from),
        ymd(to),
      ]);
    expect(batches).toEqual([
      [['001', '002', '003'], '2026-12-14', '2026-12-14'],
      [['001', '002', '003'], '2026-12-10', '2026-12-13'],
    ]);

    // The rule-2 read asked only about the candidate dates, and never counted a revoke.
    const [decisionQuery] = stubbed.queries.decisions as {
      workDate: { $in: Date[] };
      type: unknown;
    }[];
    expect(decisionQuery?.type).toEqual({ $ne: 'revoke' });
    expect(decisionQuery?.workDate.$in.map(ymd).sort()).toEqual([
      '2026-12-10',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
    ]);
  });

  it('never reaches past today, and reads nothing when the range is empty', async () => {
    await unsettledDays([a], { from: day('2026-12-14'), to: day('2026-12-20') }, { now });
    const [daysQuery] = stubbed.queries.days as { workDate: { $lte: Date } }[];
    expect(ymd(daysQuery?.workDate.$lte as Date)).toBe('2026-12-14');

    stubbed.queries.days = [];
    const empty = await unsettledDays(
      [a],
      { from: day('2026-12-14'), to: day('2026-12-13') },
      { now },
    );
    expect(empty.days).toEqual([]);
    expect(stubbed.queries.days).toEqual([]);
  });

  it('names the members employed that day with no working hours, only when asked', async () => {
    const quiet = await unsettledDays(
      [a, b, c],
      { from: day('2026-12-10'), to: day('2026-12-14') },
      { now },
    );
    expect(quiet.noWorkingHours.size).toBe(0);
    expect(expectationsForDate).not.toHaveBeenCalled();

    const asked = await unsettledDays(
      [a, b, c],
      { from: day('2026-12-10'), to: day('2026-12-14') },
      { now, noWorkingHoursOn: day('2026-12-11') },
    );
    expect([...asked.noWorkingHours]).toEqual([String(a._id)]);
    // C was hired on the 12th, so is nobody's question on the 11th.
    const [subjects] = vi.mocked(expectationsForDate).mock.calls[0] ?? [[]];
    expect(subjects.map((s) => s.id)).toEqual([String(a._id), String(b._id)]);
  });
});
