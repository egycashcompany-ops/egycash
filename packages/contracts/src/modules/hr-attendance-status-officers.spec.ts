// «مسؤولو المواقف والإجازات»: what a group's save may leave out (reporting lines design §4.7), and the
// officer's side (design §4.3, §4.5, §4.6): the outcome body with its time bound and its leave type, the list query, the leave-types query, the two shapes of the answer,
// and the first day of the listing range.
import { describe, expect, it } from 'vitest';
import { type AttendanceDecisionDto } from './hr-attendance.js';
import {
  CreateStatusOfficerGroupSchema,
  ListStatusOfficerDaysQuerySchema,
  ListStatusOfficerLeaveTypesQuerySchema,
  RecordStatusOfficerOutcomeSchema,
  STATUS_OFFICER_OUTCOMES,
  UpdateStatusOfficerGroupSchema,
  statusOfficerListingFrom,
  type StatusOfficerOutcomeResultDto,
} from './hr-attendance-status-officers.js';

const EMPLOYEE = '0123456789abcdef01234567';
const GROUP = '89abcdef0123456789abcdef';
const LEAVE_TYPE = 'fedcba9876543210fedcba98';

const issuesOf = (result: { success: boolean; error?: { issues: { path: unknown[] }[] } }) =>
  (result.error?.issues ?? []).map((issue) => issue.path.join('.'));

describe('a group’s officers', () => {
  const TITLE = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const body = { name: 'مجموعة', filter: { branchIds: [GROUP] } };
  const edit = { ...body, includeEmployeeIds: [], excludeEmployeeIds: [], isActive: true };

  it('are job titles on a new group, which covers no leave unless it says so', () => {
    const made = CreateStatusOfficerGroupSchema.parse({ ...body, officerJobTitleIds: [TITLE] });
    expect(made).toMatchObject({
      officerJobTitleIds: [TITLE],
      officerEmployeeIds: [],
      coversLeave: false,
    });
    expect(issuesOf(CreateStatusOfficerGroupSchema.safeParse(body))).toEqual([
      'officerJobTitleIds',
    ]);
  });

  it('keep what an edit does not send, and refuse one that empties them', () => {
    // A page from before titles sends neither the titles nor the leave: absent, not empty.
    const silent = UpdateStatusOfficerGroupSchema.parse({ ...edit, version: 1 });
    expect(silent.officerJobTitleIds).toBeUndefined();
    expect(silent.coversLeave).toBeUndefined();
    const emptied = { ...edit, officerJobTitleIds: [], version: 1 };
    expect(issuesOf(UpdateStatusOfficerGroupSchema.safeParse(emptied))).toEqual([
      'officerJobTitleIds',
    ]);
    const named = { ...emptied, officerEmployeeIds: [EMPLOYEE] };
    expect(UpdateStatusOfficerGroupSchema.safeParse(named).success).toBe(true);
  });
});

describe('the outcome body', () => {
  // 10 December is winter in Cairo (UTC+2); 10 July is summer (UTC+3).
  const base = { employeeId: EMPLOYEE, workDate: '2026-12-10', reason: 'كان في الموقع' };
  const present = { ...base, outcome: 'present', inAt: '2026-12-10T07:00:00.000Z' };
  const bodyFor = (outcome: string): Record<string, unknown> =>
    outcome === 'present'
      ? present
      : outcome === 'substitute'
        ? { ...base, outcome, substituteFor: '2026-12-05' }
        : outcome === 'leave'
          ? { ...base, outcome, leaveTypeId: LEAVE_TYPE }
          : { ...base, outcome };

  it('accepts every outcome with a reason', () => {
    expect([...STATUS_OFFICER_OUTCOMES]).toEqual([
      'present',
      'absent',
      'rest',
      'substitute',
      'mission',
      'leave',
      'other',
    ]);
    for (const outcome of STATUS_OFFICER_OUTCOMES) {
      expect(RecordStatusOfficerOutcomeSchema.safeParse(bodyFor(outcome)).success, outcome).toBe(
        true,
      );
    }
  });

  it('refuses «أخرى» with no comment: it would say nothing', () => {
    expect(
      issuesOf(
        RecordStatusOfficerOutcomeSchema.safeParse({ ...base, outcome: 'other', reason: ' ' }),
      ),
    ).toEqual(['reason']);
  });

  it('requires a reason of 3 to 500 characters, counted after trimming', () => {
    for (const reason of [undefined, '', '  ab  ', 'x'.repeat(501)]) {
      expect(
        issuesOf(
          RecordStatusOfficerOutcomeSchema.safeParse({ ...base, outcome: 'absent', reason }),
        ),
        String(reason),
      ).toEqual(['reason']);
    }
    expect(
      RecordStatusOfficerOutcomeSchema.safeParse({
        ...base,
        outcome: 'absent',
        reason: 'x'.repeat(500),
      }).success,
    ).toBe(true);
  });

  it('refuses a key it does not know — the decision type and the source are the server’s', () => {
    for (const extra of [{ type: 'markAbsent' }, { source: 'statusOfficer' }]) {
      expect(
        RecordStatusOfficerOutcomeSchema.safeParse({ ...base, outcome: 'absent', ...extra })
          .success,
        Object.keys(extra)[0],
      ).toBe(false);
    }
  });

  it('takes «إجازة» with its type, and a leave type on no other outcome', () => {
    const parsed = RecordStatusOfficerOutcomeSchema.parse(bodyFor('leave'));
    expect(parsed.outcome).toBe('leave');
    expect(parsed.leaveTypeId).toBe(LEAVE_TYPE);
    expect(
      issuesOf(RecordStatusOfficerOutcomeSchema.safeParse({ ...base, outcome: 'leave' })),
    ).toEqual(['leaveTypeId']);
    expect(
      issuesOf(
        RecordStatusOfficerOutcomeSchema.safeParse({ ...bodyFor('leave'), leaveTypeId: 'ANNUAL' }),
      ),
    ).toEqual(['leaveTypeId']);
    for (const outcome of ['present', 'absent', 'rest', 'substitute', 'mission', 'other']) {
      expect(
        issuesOf(
          RecordStatusOfficerOutcomeSchema.safeParse({
            ...bodyFor(outcome),
            leaveTypeId: LEAVE_TYPE,
          }),
        ),
        outcome,
      ).toEqual(['leaveTypeId']);
    }
  });

  it('takes times on «حاضر» only', () => {
    for (const outcome of ['absent', 'rest', 'substitute', 'mission', 'leave', 'other']) {
      expect(
        issuesOf(
          RecordStatusOfficerOutcomeSchema.safeParse({
            ...bodyFor(outcome),
            inAt: '2026-12-10T07:00:00.000Z',
          }),
        ),
        outcome,
      ).toEqual(['inAt']);
      expect(
        issuesOf(
          RecordStatusOfficerOutcomeSchema.safeParse({
            ...bodyFor(outcome),
            outAt: '2026-12-10T15:00:00.000Z',
          }),
        ),
        outcome,
      ).toEqual(['inAt']);
    }
  });

  it('requires an arrival on «حاضر», and the departure is optional', () => {
    expect(
      issuesOf(RecordStatusOfficerOutcomeSchema.safeParse({ ...base, outcome: 'present' })),
    ).toEqual(['inAt']);
    const parsed = RecordStatusOfficerOutcomeSchema.parse(present);
    expect(parsed.inAt?.toISOString()).toBe('2026-12-10T07:00:00.000Z');
    expect(parsed.outAt).toBeUndefined();
  });

  it('places the arrival on the work date’s Cairo day, not its UTC day', () => {
    // 22:30 UTC on the 10th is 00:30 on the 11th in Cairo: another day.
    expect(
      issuesOf(
        RecordStatusOfficerOutcomeSchema.safeParse({
          ...present,
          inAt: '2026-12-10T22:30:00.000Z',
        }),
      ),
    ).toEqual(['inAt']);
    // 22:30 UTC on the 9th is 00:30 on the 10th in Cairo: the work date.
    expect(
      RecordStatusOfficerOutcomeSchema.safeParse({ ...present, inAt: '2026-12-09T22:30:00.000Z' })
        .success,
    ).toBe(true);
    // Summer: 21:30 UTC is already the next Cairo day.
    expect(
      issuesOf(
        RecordStatusOfficerOutcomeSchema.safeParse({
          ...present,
          workDate: '2026-07-10',
          inAt: '2026-07-10T21:30:00.000Z',
        }),
      ),
    ).toEqual(['inAt']);
  });

  it('refuses a departure that is not after the arrival', () => {
    for (const outAt of ['2026-12-10T07:00:00.000Z', '2026-12-10T06:59:00.000Z']) {
      expect(
        issuesOf(RecordStatusOfficerOutcomeSchema.safeParse({ ...present, outAt })),
        outAt,
      ).toEqual(['outAt']);
    }
  });

  it('accepts a departure up to 12:00 the next Cairo day, and refuses one after it', () => {
    // Winter, UTC+2: 11:59 and 12:01 on the 11th are 09:59Z and 10:01Z.
    expect(
      RecordStatusOfficerOutcomeSchema.safeParse({ ...present, outAt: '2026-12-11T09:59:00.000Z' })
        .success,
    ).toBe(true);
    expect(
      RecordStatusOfficerOutcomeSchema.safeParse({ ...present, outAt: '2026-12-11T10:00:00.000Z' })
        .success,
    ).toBe(true);
    expect(
      issuesOf(
        RecordStatusOfficerOutcomeSchema.safeParse({
          ...present,
          outAt: '2026-12-11T10:01:00.000Z',
        }),
      ),
    ).toEqual(['outAt']);
    // Summer, UTC+3: the same wall clock is an hour earlier in UTC.
    const summer = { ...present, workDate: '2026-07-10', inAt: '2026-07-10T17:00:00.000Z' };
    expect(
      RecordStatusOfficerOutcomeSchema.safeParse({ ...summer, outAt: '2026-07-11T08:59:00.000Z' })
        .success,
    ).toBe(true);
    expect(
      issuesOf(
        RecordStatusOfficerOutcomeSchema.safeParse({
          ...summer,
          outAt: '2026-07-11T09:01:00.000Z',
        }),
      ),
    ).toEqual(['outAt']);
  });

  it('refuses a work date that is no calendar date, departure or not, without throwing', () => {
    // Years before 100 and after 9999 have no 'YYYY-MM-DD': the Cairo helpers throw there, and a
    // refinement that throws would answer a 500.
    const bodies = [
      { ...base, workDate: '0050-01-01', outcome: 'absent' },
      { ...base, workDate: '+010000-01-01', outcome: 'absent' },
      {
        ...base,
        workDate: '0050-01-01',
        outcome: 'present',
        inAt: '0050-01-01T08:00:00Z',
        outAt: '0050-01-01T10:00:00Z',
      },
      {
        ...base,
        workDate: '+010000-01-01',
        outcome: 'present',
        inAt: '+010000-01-01T08:00:00Z',
        outAt: '+010000-01-01T09:00:00Z',
      },
    ];
    for (const body of bodies) {
      expect(issuesOf(RecordStatusOfficerOutcomeSchema.safeParse(body)), body.workDate).toContain(
        'workDate',
      );
    }
    // The last calendar day has no next day to bound the departure by; the server refuses it as
    // a day in the future.
    expect(
      RecordStatusOfficerOutcomeSchema.safeParse({
        ...base,
        workDate: '9999-12-31',
        outcome: 'present',
        inAt: '9999-12-31T08:00:00Z',
        outAt: '9999-12-31T10:00:00Z',
      }).success,
    ).toBe(true);
  });

  it('requires the replaced day on «بدل», refuses it elsewhere, and never the work date', () => {
    expect(
      issuesOf(RecordStatusOfficerOutcomeSchema.safeParse({ ...base, outcome: 'substitute' })),
    ).toEqual(['substituteFor']);
    for (const outcome of ['absent', 'rest', 'mission', 'leave', 'other']) {
      expect(
        issuesOf(
          RecordStatusOfficerOutcomeSchema.safeParse({
            ...bodyFor(outcome),
            substituteFor: '2026-12-05',
          }),
        ),
        outcome,
      ).toEqual(['substituteFor']);
    }
    expect(
      issuesOf(
        RecordStatusOfficerOutcomeSchema.safeParse({ ...present, substituteFor: '2026-12-05' }),
      ),
    ).toEqual(['substituteFor']);
    for (const substituteFor of ['2026-12-10', '2026-12-10T00:00:00.000Z']) {
      expect(
        issuesOf(
          RecordStatusOfficerOutcomeSchema.safeParse({
            ...base,
            outcome: 'substitute',
            substituteFor,
          }),
        ),
        substituteFor,
      ).toEqual(['substituteFor']);
    }
    // `null` is refused rather than read as 1 January 1970.
    expect(
      RecordStatusOfficerOutcomeSchema.safeParse({
        ...base,
        outcome: 'substitute',
        substituteFor: null,
      }).success,
    ).toBe(false);
  });
});

describe('the officer list query', () => {
  it('defaults to the first page of 25, with no dates, groups or search', () => {
    expect(ListStatusOfficerDaysQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it('takes dates and several groups', () => {
    const parsed = ListStatusOfficerDaysQuerySchema.parse({
      from: '2026-11-01',
      to: '2026-12-14',
      groupId: `${GROUP},${EMPLOYEE}`,
      search: '  أحمد ',
    });
    expect(parsed.from?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(parsed.to?.toISOString()).toBe('2026-12-14T00:00:00.000Z');
    expect(parsed.groupId).toEqual([GROUP, EMPLOYEE]);
    expect(parsed.search).toBe('أحمد');
  });

  it('caps the page at 100 and refuses an empty search, a bad group or a sort', () => {
    expect(ListStatusOfficerDaysQuerySchema.safeParse({ pageSize: '100' }).success).toBe(true);
    expect(issuesOf(ListStatusOfficerDaysQuerySchema.safeParse({ pageSize: '101' }))).toEqual([
      'pageSize',
    ]);
    expect(issuesOf(ListStatusOfficerDaysQuerySchema.safeParse({ page: '0' }))).toEqual(['page']);
    expect(issuesOf(ListStatusOfficerDaysQuerySchema.safeParse({ search: '   ' }))).toEqual([
      'search',
    ]);
    expect(
      issuesOf(ListStatusOfficerDaysQuerySchema.safeParse({ search: 'x'.repeat(101) })),
    ).toEqual(['search']);
    expect(issuesOf(ListStatusOfficerDaysQuerySchema.safeParse({ groupId: 'nope' }))).toEqual([
      'groupId.0',
    ]);
    // The order is fixed: newest date first, then the employee code.
    expect(ListStatusOfficerDaysQuerySchema.safeParse({ sortBy: 'date' }).success).toBe(false);
  });
});

describe('the leave-types query', () => {
  it('takes one date, and nothing else', () => {
    expect(
      ListStatusOfficerLeaveTypesQuerySchema.parse({ date: '2026-12-10' }).date.toISOString(),
    ).toBe('2026-12-10T00:00:00.000Z');
    expect(issuesOf(ListStatusOfficerLeaveTypesQuerySchema.safeParse({}))).toEqual(['date']);
    expect(issuesOf(ListStatusOfficerLeaveTypesQuerySchema.safeParse({ date: 'today' }))).toEqual([
      'date',
    ]);
    expect(
      ListStatusOfficerLeaveTypesQuerySchema.safeParse({ date: '2026-12-10', gender: 'female' })
        .success,
    ).toBe(false);
  });

  it('refuses a date that is no calendar date, without throwing', () => {
    for (const date of ['0050-01-01', '+010000-01-01']) {
      expect(issuesOf(ListStatusOfficerLeaveTypesQuerySchema.safeParse({ date })), date).toEqual([
        'date',
      ]);
    }
  });
});

describe('what recording an outcome answers', () => {
  it('is the decision for a decision outcome, and the leave request for «إجازة»', () => {
    const decision = { id: 'decision-1', status: 'applied' } as AttendanceDecisionDto;
    const answers: StatusOfficerOutcomeResultDto[] = [
      { outcome: 'absent', decision },
      { outcome: 'leave', leaveRequestId: 'leave-1', awaitsHr: false },
    ];
    // The outcome tells the two apart, so the page reads either without a cast.
    expect(
      answers.map((answer) =>
        answer.outcome === 'leave' ? answer.leaveRequestId : answer.decision.id,
      ),
    ).toEqual(['decision-1', 'leave-1']);

    const mixed: StatusOfficerOutcomeResultDto[] = [
      // @ts-expect-error — «إجازة» answers a leave request, never a decision
      { outcome: 'leave', decision },
      // @ts-expect-error — a decision outcome answers its decision, never a leave request
      { outcome: 'absent', leaveRequestId: 'leave-1' },
    ];
    expect(mixed).toHaveLength(2);
  });
});

describe('statusOfficerListingFrom', () => {
  it('is the 1st of the previous month', () => {
    expect(statusOfficerListingFrom('2026-12-14')).toBe('2026-11-01');
    expect(statusOfficerListingFrom('2026-12-01')).toBe('2026-11-01');
    expect(statusOfficerListingFrom('2026-03-31')).toBe('2026-02-01');
  });

  it('crosses a year boundary', () => {
    expect(statusOfficerListingFrom('2026-01-05')).toBe('2025-12-01');
    expect(statusOfficerListingFrom('2026-01-01')).toBe('2025-12-01');
  });

  it('refuses something that is not a date', () => {
    expect(() => statusOfficerListingFrom('2026-02-30')).toThrow(RangeError);
    expect(() => statusOfficerListingFrom('today')).toThrow(RangeError);
  });
});
