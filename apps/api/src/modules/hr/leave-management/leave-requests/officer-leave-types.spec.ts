// The leave a status officer may record (status officers design §4.6, E-5, E-9): which types the
// officer is offered, the gender rule the leave form shares, and the two rules that differ on the
// officer's path.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { LEAVE_BLOCKING_STATUSES, LEAVE_REQUEST_STATUSES } from '@ecms/contracts';
import { type LeaveTypeDoc } from '../leave-types';
import {
  genderAllows,
  OFFICER_OVERLAP_STATUSES,
  OFFICER_WAIVED_RULES,
  officerLeaveTypeProblem,
} from './officer-leave-types';

const ANNUAL_ID = new Types.ObjectId();

/** The seeded ANNUAL shape: active, banked on itself, no certificate, no status change, any gender. */
const leaveType = (over: Partial<LeaveTypeDoc> = {}): LeaveTypeDoc =>
  ({
    _id: ANNUAL_ID,
    code: 'ANNUAL',
    active: true,
    balanceSource: 'self',
    balanceTypeId: null,
    requiresAttachment: false,
    affectsEmployeeStatus: false,
    gender: null,
    ...over,
  }) as LeaveTypeDoc;

describe('officerLeaveTypeProblem (E-9)', () => {
  it('offers a plain day off from the type’s own balance', () => {
    expect(officerLeaveTypeProblem(leaveType(), 'male')).toBeNull();
  });

  it('offers a type that draws on another type’s balance (the CASUAL shape)', () => {
    const casual = leaveType({
      _id: new Types.ObjectId(),
      code: 'CASUAL',
      balanceSource: 'otherType',
      balanceTypeId: ANNUAL_ID,
    });
    expect(officerLeaveTypeProblem(casual, 'female')).toBeNull();
  });

  it('refuses an inactive type', () => {
    expect(officerLeaveTypeProblem(leaveType({ active: false }), 'male')).toBe('inactive');
  });

  it('refuses a type that needs a certificate the officer does not have', () => {
    expect(officerLeaveTypeProblem(leaveType({ requiresAttachment: true }), 'male')).toBe(
      'requiresAttachment',
    );
  });

  it('refuses a type that draws on no balance', () => {
    expect(officerLeaveTypeProblem(leaveType({ balanceSource: 'none' }), 'male')).toBe('noBalance');
  });

  it('refuses a type that changes the employee’s status', () => {
    expect(officerLeaveTypeProblem(leaveType({ affectsEmployeeStatus: true }), 'male')).toBe(
      'affectsStatus',
    );
  });

  it('refuses a type restricted to the other gender, and only when the gender is known', () => {
    const femaleOnly = leaveType({ gender: 'female' });
    expect(officerLeaveTypeProblem(femaleOnly, 'male')).toBe('gender');
    expect(officerLeaveTypeProblem(femaleOnly, 'female')).toBeNull();
    expect(officerLeaveTypeProblem(femaleOnly, null)).toBeNull();
  });
});

describe('genderAllows (the leave form’s gender rule)', () => {
  it('refuses only a known gender that differs from the type’s', () => {
    const genders = [null, 'male', 'female'] as const;
    const refused: string[] = [];
    for (const typeGender of genders) {
      for (const employeeGender of genders) {
        if (!genderAllows(typeGender, employeeGender)) {
          refused.push(`${String(typeGender)}/${String(employeeGender)}`);
        }
      }
    }
    expect(refused).toEqual(['male/female', 'female/male']);
  });
});

describe('the rules that differ on the officer’s path', () => {
  it('waives the backdate limit and no other rule', () => {
    expect(OFFICER_WAIVED_RULES).toEqual(['backdate']);
    for (const rule of [
      'balance',
      'overlap',
      'countableDays',
      'probation',
      'gender',
      'maxPerYear',
    ]) {
      expect(OFFICER_WAIVED_RULES).not.toContain(rule);
    }
  });

  it('counts completed leaves as overlapping, besides the blocking statuses', () => {
    expect([...OFFICER_OVERLAP_STATUSES].sort()).toEqual(
      [...LEAVE_BLOCKING_STATUSES, 'completed'].sort(),
    );
    const notCounted = LEAVE_REQUEST_STATUSES.filter((s) => !OFFICER_OVERLAP_STATUSES.includes(s));
    expect(notCounted.sort()).toEqual(['cancelled', 'rejected']);
  });
});
