// The status officer's dialog rules (`status-decision-form.ts`, attendance-status-officers-design.md
// §4.5, §4.9, §10 PR 5):
//   · which outcomes a row offers — «إجازة» only inside the direct window;
//   · which fields each outcome needs, and the form's problems (the reason's 3–500 characters from
//     the server's own schema);
//   · the body: no times but on «حاضر», the replaced day only on «بدل», the type only on «إجازة»,
//     never `source`;
//   · the departure: at or before the arrival is the next day, refused after 12:00 that day; the
//     Cairo offset read from the date itself, in winter and in summer;
//   · the refusal's words: an officer code from the shared table, the leave rules from the details;
//   · the page's query: one day sent as `from` equal to `to`.
import {
  RecordStatusOfficerOutcomeSchema,
  STATUS_OFFICER_OUTCOMES,
  type StatusOfficerOutcome,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { statusDaysParams } from '../pages/StatusDecisionsPage';
import { cairoInstant } from './cairo-instant';
import {
  EMPTY_STATUS_DECISION_FORM,
  departureDay,
  fieldsFor,
  formProblems,
  hrNoteOf,
  outcomeBody,
  outcomesFor,
  refusalText,
  type StatusDecisionForm,
  type StatusDecisionRow,
} from './status-decision-form';

const EMPLOYEE = '64b7f0c2a1b2c3d4e5f60718';
const TYPE = '64b7f0c2a1b2c3d4e5f60719';
const WINTER: StatusDecisionRow = {
  employeeId: EMPLOYEE,
  date: '2026-01-15',
  landsPendingHr: false,
};
const SUMMER: StatusDecisionRow = {
  employeeId: EMPLOYEE,
  date: '2026-07-15',
  landsPendingHr: false,
};
const OLD: StatusDecisionRow = { ...WINTER, landsPendingHr: true };

const formOf = (changes: Partial<StatusDecisionForm>): StatusDecisionForm => ({
  ...EMPTY_STATUS_DECISION_FORM,
  reason: 'was at the client site',
  ...changes,
});

describe('the outcomes a row offers', () => {
  it('offers «إجازة» only when the day is inside the direct window', () => {
    expect(outcomesFor({ landsPendingHr: false })).toEqual(STATUS_OFFICER_OUTCOMES);
    expect(outcomesFor({ landsPendingHr: true })).toEqual([
      'present',
      'absent',
      'rest',
      'substitute',
      'mission',
      'other',
    ]);
  });

  it('refuses «إجازة» on an older day even if it were chosen', () => {
    expect(formProblems(formOf({ outcome: 'leave', leaveTypeId: TYPE }), OLD)).toContain('outcome');
    expect(formProblems(formOf({ outcome: 'leave', leaveTypeId: TYPE }), WINTER)).toEqual([]);
  });
});

describe('the fields each outcome needs', () => {
  it('asks for the times on «حاضر», the day on «بدل», the type on «إجازة», nothing else', () => {
    const fields = Object.fromEntries(STATUS_OFFICER_OUTCOMES.map((o) => [o, fieldsFor(o)]));
    expect(fields).toEqual({
      present: ['inTime', 'outTime'],
      absent: [],
      rest: [],
      substitute: ['substituteFor'],
      mission: [],
      leave: ['leaveTypeId'],
      other: [],
    });
    expect(fieldsFor(null)).toEqual([]);
  });
});

describe('the form’s problems', () => {
  it('opens with nothing chosen and nothing typed: no outcome and no reason', () => {
    expect(formProblems(EMPTY_STATUS_DECISION_FORM, WINTER)).toEqual(['outcome', 'reason']);
  });

  it('holds the reason to 3–500 characters, trimmed, as the server does', () => {
    expect(formProblems(formOf({ outcome: 'absent', reason: '  ab  ' }), WINTER)).toEqual([
      'reason',
    ]);
    expect(formProblems(formOf({ outcome: 'absent', reason: 'abc' }), WINTER)).toEqual([]);
    expect(formProblems(formOf({ outcome: 'absent', reason: 'x'.repeat(500) }), WINTER)).toEqual(
      [],
    );
    expect(formProblems(formOf({ outcome: 'absent', reason: 'x'.repeat(501) }), WINTER)).toEqual([
      'reason',
    ]);
  });

  it('needs an arrival on «حاضر», and lets the departure be left out', () => {
    expect(formProblems(formOf({ outcome: 'present' }), WINTER)).toEqual(['inTime']);
    expect(formProblems(formOf({ outcome: 'present', inTime: '09:00' }), WINTER)).toEqual([]);
    expect(
      formProblems(formOf({ outcome: 'present', inTime: '09:00', outTime: '17:00' }), WINTER),
    ).toEqual([]);
  });

  it('names the replaced day on «بدل», and never the day itself', () => {
    expect(formProblems(formOf({ outcome: 'substitute' }), WINTER)).toEqual(['substituteFor']);
    expect(
      formProblems(formOf({ outcome: 'substitute', substituteFor: WINTER.date }), WINTER),
    ).toEqual(['substituteSameDay']);
    expect(
      formProblems(formOf({ outcome: 'substitute', substituteFor: '2026-01-10' }), WINTER),
    ).toEqual([]);
  });

  it('needs a leave type on «إجازة»', () => {
    expect(formProblems(formOf({ outcome: 'leave' }), WINTER)).toEqual(['leaveType']);
  });

  it('asks nothing more of the outcomes that only decide the day', () => {
    for (const outcome of ['absent', 'rest', 'mission', 'other'] as const) {
      expect(formProblems(formOf({ outcome }), WINTER), outcome).toEqual([]);
    }
  });
});

describe('the body', () => {
  const typed = {
    inTime: '09:00',
    outTime: '17:00',
    substituteFor: '2026-01-10',
    leaveTypeId: TYPE,
  } satisfies Partial<StatusDecisionForm>;

  it('sends only the chosen outcome’s fields, whatever else was typed, and never `source`', () => {
    const keys = (outcome: StatusOfficerOutcome): string[] =>
      Object.keys(outcomeBody(formOf({ ...typed, outcome }), WINTER) ?? {}).sort();
    const base = ['employeeId', 'outcome', 'reason', 'workDate'];
    expect(keys('present')).toEqual([...base, 'inAt', 'outAt'].sort());
    expect(keys('absent')).toEqual(base);
    expect(keys('rest')).toEqual(base);
    expect(keys('mission')).toEqual(base);
    expect(keys('other')).toEqual(base);
    expect(keys('substitute')).toEqual([...base, 'substituteFor'].sort());
    expect(keys('leave')).toEqual([...base, 'leaveTypeId'].sort());
    for (const outcome of STATUS_OFFICER_OUTCOMES) {
      const body = outcomeBody(formOf({ ...typed, outcome }), WINTER);
      expect(body, outcome).not.toHaveProperty('source');
      // The server's own schema takes every one of them.
      expect(RecordStatusOfficerOutcomeSchema.safeParse(body).success, outcome).toBe(true);
    }
  });

  it('sends no departure when none was typed, and the work date as a calendar day', () => {
    const body = outcomeBody(formOf({ outcome: 'present', inTime: '09:00' }), WINTER);
    expect(body).not.toHaveProperty('outAt');
    expect(body?.workDate.toISOString()).toBe('2026-01-15T00:00:00.000Z');
    expect(body?.reason).toBe('was at the client site');
    expect(outcomeBody(EMPTY_STATUS_DECISION_FORM, WINTER)).toBeNull();
  });

  it('sends the replaced day as a calendar day too', () => {
    const body = outcomeBody(
      formOf({ outcome: 'substitute', substituteFor: '2026-01-10' }),
      WINTER,
    );
    expect(body?.substituteFor?.toISOString()).toBe('2026-01-10T00:00:00.000Z');
  });
});

describe('the times', () => {
  it('reads the Cairo offset from the date itself: +2 in winter, +3 in summer', () => {
    expect(cairoInstant('2026-01-15', '09:00').toISOString()).toBe('2026-01-15T07:00:00.000Z');
    expect(cairoInstant('2026-07-15', '09:00').toISOString()).toBe('2026-07-15T06:00:00.000Z');
    const winter = outcomeBody(
      formOf({ outcome: 'present', inTime: '09:00', outTime: '17:00' }),
      WINTER,
    );
    expect(winter?.inAt?.toISOString()).toBe('2026-01-15T07:00:00.000Z');
    expect(winter?.outAt?.toISOString()).toBe('2026-01-15T15:00:00.000Z');
    const summer = outcomeBody(
      formOf({ outcome: 'present', inTime: '09:00', outTime: '17:00' }),
      SUMMER,
    );
    expect(summer?.inAt?.toISOString()).toBe('2026-07-15T06:00:00.000Z');
    expect(summer?.outAt?.toISOString()).toBe('2026-07-15T14:00:00.000Z');
  });

  it('puts a departure at or before the arrival on the next day', () => {
    expect(departureDay('2026-01-15', '09:00', '17:00')).toBe('2026-01-15');
    expect(departureDay('2026-01-15', '22:00', '06:00')).toBe('2026-01-16');
    expect(departureDay('2026-01-15', '09:00', '09:00')).toBe('2026-01-16');
    // Across a month and a year.
    expect(departureDay('2026-12-31', '22:00', '06:00')).toBe('2027-01-01');
    const night = outcomeBody(
      formOf({ outcome: 'present', inTime: '22:00', outTime: '06:00' }),
      SUMMER,
    );
    expect(night?.inAt?.toISOString()).toBe('2026-07-15T19:00:00.000Z');
    expect(night?.outAt?.toISOString()).toBe('2026-07-16T03:00:00.000Z');
  });

  it('refuses a next-day departure after 12:00, and takes one at 12:00', () => {
    const at = (outTime: string, row: StatusDecisionRow = WINTER): string[] =>
      formProblems(formOf({ outcome: 'present', inTime: '22:00', outTime }), row);
    expect(at('12:00')).toEqual([]);
    expect(at('12:01')).toEqual(['outTooLate']);
    expect(at('12:00', SUMMER)).toEqual([]);
    expect(at('12:01', SUMMER)).toEqual(['outTooLate']);
    // A same-day departure is not held to noon.
    expect(
      formProblems(formOf({ outcome: 'present', inTime: '09:00', outTime: '23:00' }), WINTER),
    ).toEqual([]);
  });
});

describe('the refusal’s words', () => {
  it('words an officer code from the shared table', () => {
    const settled = new ApiError(
      'STATUS_OFFICER_DAY_SETTLED',
      'This day already has a status',
      409,
    );
    expect(refusalText(settled, 'ar')).toBe('هذا اليوم له موقف بالفعل.');
    expect(refusalText(settled, 'en')).toBe('This day already has a status.');
    expect(refusalText(settled, 'ar')).toBe(errorMessage(settled, 'ar'));
  });

  it('words a leave rule from the details, as the leave form does, in both languages', () => {
    const balance = new ApiError(
      'BUSINESS_RULE_VIOLATION',
      'leave request violates: balance',
      422,
      [{ code: 'balance', message: 'insufficient leave balance for the requested span' }],
    );
    expect(refusalText(balance, 'ar')).toBe(translate('ar', 'leave.rule.balance'));
    expect(refusalText(balance, 'en')).toBe(translate('en', 'leave.rule.balance'));
    expect(refusalText(balance, 'ar')).toBe('الرصيد غير كافٍ');
    expect(refusalText(balance, 'en')).toBe('Insufficient balance');
  });

  it('joins several rules, each once', () => {
    const several = new ApiError('BUSINESS_RULE_VIOLATION', 'leave request violates: …', 422, [
      { code: 'balance', message: 'balance' },
      { code: 'overlap', message: 'overlap' },
      { code: 'balance', message: 'balance' },
    ]);
    expect(refusalText(several, 'ar')).toBe('الرصيد غير كافٍ، يتداخل مع طلب قائم');
    expect(refusalText(several, 'en')).toBe('Insufficient balance, Overlaps an existing request');
  });

  it('falls back to errorMessage when the details name no leave rule', () => {
    const bare = new ApiError('BUSINESS_RULE_VIOLATION', 'leave request violates: balance', 422);
    const unknown = new ApiError('BUSINESS_RULE_VIOLATION', 'leave request violates: x', 422, [
      { code: 'somethingNew', message: 'x' },
    ]);
    for (const locale of ['ar', 'en'] as const) {
      expect(refusalText(bare, locale)).toBe(errorMessage(bare, locale));
      expect(refusalText(unknown, locale)).toBe(errorMessage(unknown, locale));
    }
    const offline = new TypeError('Failed to fetch');
    expect(refusalText(offline, 'ar')).toBe(errorMessage(offline, 'ar'));
  });

  it('says a type that is not offered by its own words, never by its reasons', () => {
    // `gender` is also a leave rule's name; here it is the reason a type is not offered.
    const notOffered = new ApiError(
      'STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED',
      'this leave type cannot be recorded by a status officer',
      422,
      [{ code: 'gender', message: 'gender' }],
    );
    expect(refusalText(notOffered, 'ar')).toBe('لا يمكن تسجيل هذا النوع من الإجازات من هنا.');
    expect(refusalText(notOffered, 'en')).toBe('This leave type cannot be recorded here.');
  });
});

describe('what waits for HR', () => {
  const row = (landsPendingHr: boolean, leaveNeedsHr: boolean) => ({
    landsPendingHr,
    leaveNeedsHr,
  });

  it('says so of any outcome on an older day, before one is chosen', () => {
    expect(hrNoteOf(null, row(true, false))).toBe('attendance.statusDecisions.oldDay');
    expect(hrNoteOf('absent', row(true, true))).toBe('attendance.statusDecisions.oldDay');
  });

  it('says so of a «إجازة» recorded by the manager, and of nothing else inside the window', () => {
    expect(hrNoteOf('leave', row(false, true))).toBe('attendance.statusDecisions.leaveForHr');
    expect(hrNoteOf('leave', row(false, false))).toBeNull();
    expect(hrNoteOf('absent', row(false, true))).toBeNull();
    expect(hrNoteOf(null, row(false, true))).toBeNull();
  });
});

describe('the page’s query', () => {
  it('sends one day as `from` equal to `to`, and the whole range as neither', () => {
    expect(statusDaysParams({ day: '2026-12-10' })).toEqual({
      page: 1,
      pageSize: 25,
      from: '2026-12-10',
      to: '2026-12-10',
    });
    expect(statusDaysParams({})).toEqual({ page: 1, pageSize: 25 });
    // An address-bar value that is not a calendar day is no filter, rather than a 400.
    expect(statusDaysParams({ day: '2026-13-40' })).toEqual({ page: 1, pageSize: 25 });
  });

  it('sends the groups as a list and the search trimmed', () => {
    expect(statusDaysParams({ groupIds: ['a', 'b'], q: '  1234 ', page: 2 })).toEqual({
      page: 2,
      pageSize: 25,
      groupId: ['a', 'b'],
      search: '1234',
    });
  });
});
