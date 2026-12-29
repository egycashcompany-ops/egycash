// The attendance vocabularies and boundary rules, pinned. The enums are CONTRACTS — the feed's
// §15.1 consumers key on them — so a value added or renamed must move a value here on purpose.
import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_DAY_FLAGS,
  ATTENDANCE_DECISION_TYPES,
  ATTENDANCE_DISPLAY_LABELS,
  ATTENDANCE_DISPLAY_STATUSES,
  ATTENDANCE_FEED_FIELDS,
  AttendancePeriodFrozenPayloadV1,
  ATTENDANCE_DAY_STATUSES,
  ATTENDANCE_PUNCH_DIRECTIONS,
  ATTENDANCE_PUNCH_SOURCES,
  CreateAttendanceDecisionSchema,
  CreateAttendanceRegularizationObject,
  CreateAttendanceRegularizationSchema,
  CreateShiftSchema,
  CreateShiftAssignmentSchema,
  HrAttendanceEvents,
  HrAttendanceSettingKeys,
  HrAttendanceTemplates,
  ImportPunchesSchema,
  QueuedAttendanceRegularizationSchema,
  RecomputeAttendanceDaysSchema,
  displayStatusOf,
} from './hr-attendance.js';

describe('closed vocabularies', () => {
  it('pins the day statuses of §2 — one enum, one value per day', () => {
    // `checkedIn` is a deliberate contract change (owner ruling, 2026-11-17). The branch devices
    // show 70–90% of employees scan on arrival and never scan out, so a check-in with no
    // check-out is the ordinary working day here; it used to derive as `incomplete`, which is
    // toned as a fault and priced at nothing. It counts as an attended day.
    //
    // `incomplete` STAYS in the vocabulary although nothing derives it any more: rows written
    // before that ruling carry it, and a value that exists in the database must stay nameable by
    // the enum that reads it. Payroll deliberately leaves it out of the attended statuses so no
    // frozen month is restated — see `attendance-quantities.ts`.
    //
    // `noSchedule` is the thirteenth: nobody has said when this person works. It was reported as
    // `dayOff` until production showed a whole branch marked «يوم راحة» on a Tuesday — a claim
    // that the company owed them no work, which nobody had made. `dayOff` stays in the enum for
    // the rows already carrying it, and nothing derives it any more.
    //
    // `pending` is the twelfth (stage 2): the day that is still being lived. It is written only
    // for a date in progress and is payroll-neutral by construction, and once the date is past the
    // read paths resolve it to `absent` — so it is a status that can be stored but can never be a
    // date's final answer.
    //
    // `noRecord` is the fourteenth: ECMS has nothing for this employee on this date. It is the one
    // value here that the ENGINE NEVER PRODUCES — only the read-time resolution does, for an
    // employed person whose past date was never concluded. It replaced answering `null` and having
    // the caller drop the line, which is what made a sheet for any past date list four or five
    // names out of a hundred. It is not an absence: an absence is a conclusion, and this is the
    // absence of one, so it is payroll-neutral and never stored.
    //
    // `checkedOut` is the fifteenth: a Check-out with no Check-in that day, «انصراف فقط». It used to
    // derive as `checkedIn`, which put the leaving time in the «حضور» column. A presence like
    // `checkedIn`, priced the same, so no payroll figure moves.
    //
    // `substituteDay` and `mission` are the sixteenth and seventeenth, two answers a status officer
    // gives for a day nobody punched (P-ATT-SO). «بدل» is a day off in place of a worked one,
    // payroll-neutral like `dayOff`; «مأمورية» is work away from the post, an attended day by the
    // owner's ruling (E-1). Both come only from a decision, never from the punches.
    //
    // `other` is the eighteenth: «أخرى», an officer's answer that only its written comment explains
    // (owner, 2026-12-29). Payroll-neutral like `dayOff`.
    expect([...ATTENDANCE_DAY_STATUSES]).toEqual([
      'present',
      'checkedIn',
      'checkedOut',
      'late',
      'earlyLeave',
      'lateAndEarly',
      'pending',
      'absent',
      'onLeave',
      'weekend',
      'holiday',
      'incomplete',
      'dayOff',
      'noSchedule',
      'noRecord',
      'substituteDay',
      'mission',
      'other',
    ]);
  });

  it('pins the decision types — the outright answers sit before `revoke`', () => {
    expect([...ATTENDANCE_DECISION_TYPES]).toEqual([
      'markPresent',
      'markAbsent',
      'editTimes',
      'markRest',
      'markSubstitute',
      'markMission',
      'markOther',
      'revoke',
    ]);
  });

  it('shows the officers’ statuses as themselves, in both languages', () => {
    // A «بدل» is not folded into «يوم راحة» the way `weekend` is: the owner keeps the two apart.
    expect(displayStatusOf('substituteDay')).toBe('substituteDay');
    expect(displayStatusOf('mission')).toBe('mission');
    expect(ATTENDANCE_DISPLAY_STATUSES).toContain('substituteDay');
    expect(ATTENDANCE_DISPLAY_STATUSES).toContain('mission');
    expect(ATTENDANCE_DISPLAY_LABELS.substituteDay).toEqual({ ar: 'بدل', en: 'Substitute day' });
    expect(ATTENDANCE_DISPLAY_LABELS.mission).toEqual({ ar: 'مأمورية', en: 'Mission' });
    expect(displayStatusOf('other')).toBe('other');
    expect(ATTENDANCE_DISPLAY_LABELS.other).toEqual({ ar: 'أخرى', en: 'Other' });
  });

  it('pins sources, directions and flags', () => {
    // AT-D2 (D12.3/D12.4) added `regularization` and `regularizedPunch`. Both are deliberate
    // contract changes, made by the rule the flag vocabulary's own comment states: an approved
    // two-step correction and an HR hand-entry used to write the same source and raise the same
    // day flag, so a reviewer could not tell a decision from a keystroke.
    //
    // D13 (2026-11-30) added `mobile` — the phone check-in, written only by the phone punch
    // service and never claimable by `RecordPunchSchema`.
    expect([...ATTENDANCE_PUNCH_SOURCES]).toEqual([
      'device',
      'manual',
      'regularization',
      'web',
      'mobile',
    ]);
    expect([...ATTENDANCE_PUNCH_DIRECTIONS]).toEqual(['in', 'out', 'unknown']);
    // Stage 3 added `overriddenByManager`: a day whose status a manager DECIDED rather than the
    // engine derived. It is a flag and not a status because the status is still a real answer
    // about the day — the flag says where that answer came from, and that the device's punches
    // are still standing underneath it.
    expect([...ATTENDANCE_DAY_FLAGS]).toEqual([
      'crossBranchPunch',
      'manualPunch',
      'regularizedPunch',
      'overriddenByManager',
      // The person pressed Check-in or Check-out more than once that day. A FILTER, never a
      // warning: only the employee's scan log shows it, and the day tags and CSV notes drop it.
      'repeatedPunches',
    ]);
  });

  it('pins the event names and the hr.attendance.* setting keys (D-PR-01)', () => {
    expect(Object.values(HrAttendanceEvents)).toEqual([
      'hr.attendance.punchRecorded',
      'hr.attendance.punchesImported',
      'hr.attendance.dayComputed',
      'hr.attendance.dayAbsent',
      'hr.attendance.periodFrozen',
      'hr.attendance.regularizationRequested',
      'hr.attendance.regularizationDecided',
      'hr.attendance.overtimeApproved',
    ]);
    expect(Object.values(HrAttendanceSettingKeys)).toEqual([
      'hr.attendance.selfPunchEnabled',
      'hr.attendance.autoComputeHour',
      'hr.attendance.overtimeRequiresApproval',
      'hr.attendance.absenceNotify',
      // D14: whether any working time — a shift, a department's hours, the pattern below — is in
      // force at all. Ships false: a day is its check-in and its check-out.
      'hr.attendance.workingTimesEnabled',
      // The default working pattern (stage 1b) — six scalars rather than one object, because the
      // settings screen can only edit boolean, number and string, and HR owns these hours. All
      // six take a per-branch override; `enabled` ships false so the pattern is inert.
      'hr.attendance.defaultPattern.enabled',
      'hr.attendance.defaultPattern.startTime',
      'hr.attendance.defaultPattern.endTime',
      'hr.attendance.defaultPattern.breakMinutes',
      'hr.attendance.defaultPattern.graceInMinutes',
      'hr.attendance.defaultPattern.graceOutMinutes',
      // Stage 3: how far back a manager decides alone before HR has to approve.
      'hr.attendance.decisionApprovalAfterDays',
      // Stage 4: the volume above which the review screen flags a manager for a LOOK. It blocks
      // nothing — a broken reader produces many legitimate changes — so it is a prompt, not a cap.
      'hr.attendance.decisionWeeklyReviewThreshold',
      // Task 2: how old a scan may be and still be imported, 0 meaning no limit. It replaces the
      // 90-day constant that was keeping two years of the branch machines' history out of ECMS.
      'hr.attendance.importMaxAgeDays',
      // How close two scans must be to count as ONE visit to the reader. It answers the owner's
      // five «حاضر with zero worked minutes» rows of 18 November: a finger that read poorly and was
      // presented again seconds later became an arrival AND a departure, because the K40 Pro logs
      // no direction and the pairing is positional.
      'hr.attendance.minPunchGapMinutes',
      // Whether a working day with no scan is an ACCUSATION. Off by the owner's ruling of the same
      // day («lateness only for now»), so such a day reads «لا يوجد تسجيل» rather than «غائب» and
      // nothing new reaches payroll's absent-day count while two years of history are re-derived.
      'hr.attendance.countAbsence',
      // Hours per department: `{ [departmentId]: { hours, startTime } }`. An employee with no shift
      // assignment is measured against their department before the company pattern.
      'hr.attendance.departmentHours',
    ]);
    // §9 names five notification templates; the status officers' morning count is the sixth
    // (attendance-status-officers-design.md §4.7).
    expect(Object.values(HrAttendanceTemplates)).toEqual([
      'hr.attendance.regularizationSubmitted',
      'hr.attendance.regularizationDecided',
      'hr.attendance.overtimeApproved',
      'hr.attendance.absenceRecorded',
      'hr.attendance.missingCheckout',
      'hr.attendance.statusOfficerDaysWaiting',
    ]);
  });

  it('pins the §15.1 feed contract — twelve fields, by name and in order (D10)', () => {
    expect([...ATTENDANCE_FEED_FIELDS]).toEqual([
      'employeeId',
      'workDate',
      'status',
      'shiftId',
      'workedMinutes',
      'lateMinutes',
      'earlyLeaveMinutes',
      'approvedOvertimeMinutes',
      'leaveId',
      'branchId',
      'flags',
      'frozenAt',
    ]);
  });

  it('the periodFrozen payload names a YYYY-MM period and counts the newly stamped rows', () => {
    expect(
      AttendancePeriodFrozenPayloadV1.safeParse({
        period: '2026-07',
        from: '2026-07-01',
        to: '2026-07-31',
        frozenRows: 310,
      }).success,
    ).toBe(true);
    expect(
      AttendancePeriodFrozenPayloadV1.safeParse({
        period: '2026-07',
        from: '2026-07-01',
        to: '2026-07-31',
        frozenRows: -1,
      }).success,
    ).toBe(false);
  });
});

describe('shift time coherence', () => {
  const shift = {
    code: 'GENERAL',
    name: { ar: 'عامة', en: 'General' },
    startTime: '09:00',
    endTime: '17:00',
  };

  it('accepts a same-day shift and a midnight-crossing one', () => {
    expect(CreateShiftSchema.safeParse(shift).success).toBe(true);
    expect(
      CreateShiftSchema.safeParse({
        ...shift,
        code: 'NIGHT',
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
      }).success,
    ).toBe(true);
  });

  it('refuses a same-day shift that ends before it starts, and the inverse night error', () => {
    expect(
      CreateShiftSchema.safeParse({ ...shift, startTime: '17:00', endTime: '09:00' }).success,
    ).toBe(false);
    expect(
      CreateShiftSchema.safeParse({
        ...shift,
        startTime: '09:00',
        endTime: '17:00',
        crossesMidnight: true,
      }).success,
    ).toBe(false);
  });

  it('refuses a lowercase code and a bad time', () => {
    expect(CreateShiftSchema.safeParse({ ...shift, code: 'general' }).success).toBe(false);
    expect(CreateShiftSchema.safeParse({ ...shift, startTime: '25:00' }).success).toBe(false);
  });
});

describe('assignment and recompute boundaries', () => {
  it('an assignment interval may not end before it starts', () => {
    const id = '0123456789abcdef01234567';
    expect(
      CreateShiftAssignmentSchema.safeParse({
        employeeId: id,
        shiftId: id,
        fromDate: '2026-07-15',
        toDate: '2026-07-14',
      }).success,
    ).toBe(false);
  });

  it('recompute is capped at 92 days — repair tool, not batch job', () => {
    const ok = RecomputeAttendanceDaysSchema.safeParse({ from: '2026-06-01', to: '2026-08-30' });
    expect(ok.success).toBe(true);
    const tooWide = RecomputeAttendanceDaysSchema.safeParse({
      from: '2026-01-01',
      to: '2026-06-01',
    });
    expect(tooWide.success).toBe(false);
  });

  it('an import batch is bounded and rows carry the permanent employeeNumber', () => {
    expect(
      ImportPunchesSchema.safeParse({
        rows: [{ employeeNumber: '000125', at: '2026-07-15T09:00:00Z', deviceId: 'dev-1' }],
      }).success,
    ).toBe(true);
    expect(ImportPunchesSchema.safeParse({ rows: [] }).success).toBe(false);
  });
});

// The offline-mode design §3.11–§3.12: a self-service filing carries the id that makes it
// idempotent; HR's direct edit (D7) is a decision, so it never carries one; and the phone's send
// queue holds only a filing for oneself.
describe('the regularization client request id', () => {
  const ID = '6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6';
  const EMPLOYEE = '0123456789abcdef01234567';
  const filing = {
    workDate: '2026-07-15',
    proposedInAt: '2026-07-15T06:00:00.000Z',
    proposedOutAt: '2026-07-15T14:00:00.000Z',
    reason: 'forgot to punch out',
  };
  const issuesOf = (result: { success: boolean; error?: { issues: { path: unknown[] }[] } }) =>
    (result.error?.issues ?? []).map((issue) => issue.path.join('.'));

  it('is optional: a filing without one parses as it always did, for oneself and for HR', () => {
    expect(CreateAttendanceRegularizationSchema.safeParse(filing).success).toBe(true);
    expect(
      CreateAttendanceRegularizationSchema.safeParse({ ...filing, employeeId: EMPLOYEE }).success,
    ).toBe(true);
  });

  it('is a UUID, carried through as given', () => {
    const parsed = CreateAttendanceRegularizationSchema.parse({ ...filing, clientRequestId: ID });
    expect(parsed.clientRequestId).toBe(ID);
    for (const bad of ['not-a-uuid', '', '6f1c2a4e8b3d4c5e9f60718293a4b5c6', 42]) {
      const result = CreateAttendanceRegularizationSchema.safeParse({
        ...filing,
        clientRequestId: bad,
      });
      expect(result.success, String(bad)).toBe(false);
      expect(issuesOf(result)).toContain('clientRequestId');
    }
  });

  it('is never sent with employeeId: a direct edit cannot be replayed', () => {
    const result = CreateAttendanceRegularizationSchema.safeParse({
      ...filing,
      employeeId: EMPLOYEE,
      clientRequestId: ID,
    });
    expect(result.success).toBe(false);
    expect(issuesOf(result)).toEqual(['clientRequestId']);
  });

  it('keeps the proposed-span rule and the strictness', () => {
    const backwards = CreateAttendanceRegularizationSchema.safeParse({
      ...filing,
      clientRequestId: ID,
      proposedOutAt: '2026-07-15T05:00:00.000Z',
    });
    expect(issuesOf(backwards)).toEqual(['proposedOutAt']);
    expect(
      CreateAttendanceRegularizationSchema.safeParse({ ...filing, idempotencyKey: ID }).success,
    ).toBe(false);
  });

  it('exports the object before its refinements, with both fields', () => {
    expect(Object.keys(CreateAttendanceRegularizationObject.shape).sort()).toEqual([
      'clientRequestId',
      'employeeId',
      'proposedInAt',
      'proposedOutAt',
      'reason',
      'workDate',
    ]);
  });

  it("the send queue's kind holds a filing for oneself only, under the same rules", () => {
    expect(QueuedAttendanceRegularizationSchema.safeParse(filing).success).toBe(true);
    expect(
      QueuedAttendanceRegularizationSchema.safeParse({ ...filing, clientRequestId: ID }).success,
    ).toBe(true);
    // No employeeId, with or without an id: the schema is strict and has no such field.
    for (const body of [
      { ...filing, employeeId: EMPLOYEE },
      { ...filing, employeeId: EMPLOYEE, clientRequestId: ID },
    ]) {
      const result = QueuedAttendanceRegularizationSchema.safeParse(body);
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((issue) => issue.code)).toContain('unrecognized_keys');
    }
    expect(
      issuesOf(
        QueuedAttendanceRegularizationSchema.safeParse({
          ...filing,
          proposedOutAt: '2026-07-15T05:00:00.000Z',
        }),
      ),
    ).toEqual(['proposedOutAt']);
    expect(
      QueuedAttendanceRegularizationSchema.safeParse({ ...filing, clientRequestId: 'nope' })
        .success,
    ).toBe(false);
  });
});

// The manager and HR decision body (P-ATT-SO §4.4): the three outright answers carry no times, as
// `markAbsent` does, and only «بدل» names the day it replaces — never the day itself (E-7).
describe('the day decision body', () => {
  const EMPLOYEE = '0123456789abcdef01234567';
  const base = { employeeId: EMPLOYEE, workDate: '2026-11-03', reason: 'settled by HR' };
  const issuesOf = (result: { success: boolean; error?: { issues: { path: unknown[] }[] } }) =>
    (result.error?.issues ?? []).map((issue) => issue.path.join('.'));

  it('accepts a rest day, a mission and a «بدل» without times', () => {
    expect(CreateAttendanceDecisionSchema.safeParse({ ...base, type: 'markRest' }).success).toBe(
      true,
    );
    expect(CreateAttendanceDecisionSchema.safeParse({ ...base, type: 'markMission' }).success).toBe(
      true,
    );
    const substitute = CreateAttendanceDecisionSchema.parse({
      ...base,
      type: 'markSubstitute',
      substituteFor: '2026-10-31',
    });
    expect(substitute.substituteFor?.toISOString()).toBe('2026-10-31T00:00:00.000Z');
  });

  it('refuses times on every type that decides the day outright', () => {
    for (const type of ['markAbsent', 'markRest', 'markSubstitute', 'markMission']) {
      const result = CreateAttendanceDecisionSchema.safeParse({
        ...base,
        type,
        inAt: '2026-11-03T07:00:00.000Z',
        ...(type === 'markSubstitute' ? { substituteFor: '2026-10-31' } : {}),
      });
      expect(result.success, type).toBe(false);
      expect(issuesOf(result), type).toEqual(['inAt']);
      const departure = CreateAttendanceDecisionSchema.safeParse({
        ...base,
        type,
        outAt: '2026-11-03T15:00:00.000Z',
        ...(type === 'markSubstitute' ? { substituteFor: '2026-10-31' } : {}),
      });
      expect(departure.success, type).toBe(false);
    }
  });

  it('does not take «أخرى»: a status officer alone records it', () => {
    expect(
      issuesOf(CreateAttendanceDecisionSchema.safeParse({ ...base, type: 'markOther' })),
    ).toEqual(['type']);
  });

  it('still requires an arrival on markPresent and editTimes', () => {
    expect(
      issuesOf(CreateAttendanceDecisionSchema.safeParse({ ...base, type: 'markPresent' })),
    ).toEqual(['inAt']);
    expect(
      CreateAttendanceDecisionSchema.safeParse({
        ...base,
        type: 'markPresent',
        inAt: '2026-11-03T07:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('requires the replaced day on «بدل», and refuses it equal to the work date', () => {
    expect(
      issuesOf(CreateAttendanceDecisionSchema.safeParse({ ...base, type: 'markSubstitute' })),
    ).toEqual(['substituteFor']);
    expect(
      issuesOf(
        CreateAttendanceDecisionSchema.safeParse({
          ...base,
          type: 'markSubstitute',
          substituteFor: '2026-11-03',
        }),
      ),
    ).toEqual(['substituteFor']);
    // The same calendar day sent as an instant is still the same day.
    expect(
      issuesOf(
        CreateAttendanceDecisionSchema.safeParse({
          ...base,
          type: 'markSubstitute',
          substituteFor: '2026-11-03T00:00:00.000Z',
        }),
      ),
    ).toEqual(['substituteFor']);
    // Coerced as they are, these would each be 1 January 1970: a replaced day nobody chose. `null`
    // is the DTO's «no replaced day», so a client may well send it back.
    for (const substituteFor of [null, 0, '']) {
      const result = CreateAttendanceDecisionSchema.safeParse({
        ...base,
        type: 'markSubstitute',
        substituteFor,
      });
      expect(result.success, String(substituteFor)).toBe(false);
      expect(issuesOf(result), String(substituteFor)).toEqual(['substituteFor']);
    }
    // A Date, as the web's dialog builds it, is still a date.
    expect(
      CreateAttendanceDecisionSchema.safeParse({
        ...base,
        type: 'markSubstitute',
        substituteFor: new Date('2026-10-31'),
      }).success,
    ).toBe(true);
  });

  it('refuses the replaced day on every other type', () => {
    for (const [type, extra] of [
      ['markAbsent', {}],
      ['markRest', {}],
      ['markMission', {}],
      ['markPresent', { inAt: '2026-11-03T07:00:00.000Z' }],
      ['editTimes', { inAt: '2026-11-03T07:00:00.000Z', outAt: '2026-11-03T15:00:00.000Z' }],
    ] as const) {
      const result = CreateAttendanceDecisionSchema.safeParse({
        ...base,
        type,
        ...extra,
        substituteFor: '2026-10-31',
      });
      expect(result.success, type).toBe(false);
      expect(issuesOf(result), type).toEqual(['substituteFor']);
    }
  });

  it('never takes `source` or `revoke` from the body', () => {
    expect(
      CreateAttendanceDecisionSchema.safeParse({
        ...base,
        type: 'markRest',
        source: 'statusOfficer',
      }).success,
    ).toBe(false);
    expect(CreateAttendanceDecisionSchema.safeParse({ ...base, type: 'revoke' }).success).toBe(
      false,
    );
  });
});
