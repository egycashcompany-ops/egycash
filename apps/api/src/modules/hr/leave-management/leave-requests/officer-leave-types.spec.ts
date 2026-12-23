// The leave a status officer may record (status officers design §4.6, E-9): which types the officer
// is offered, and the gender rule the leave form shares.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { type LeaveTypeDoc } from '../leave-types';
import { genderAllows, officerLeaveTypeProblem } from './officer-leave-types';

const ANNUAL_ID = new Types.ObjectId();

/** The seeded REGULAR shape: active, drawn from the annual balance, no certificate, any gender. */
const leaveType = (over: Partial<LeaveTypeDoc> = {}): LeaveTypeDoc =>
  ({
    _id: new Types.ObjectId(),
    code: 'REGULAR',
    active: true,
    balanceSource: 'otherType',
    balanceTypeId: ANNUAL_ID,
    requiresAttachment: false,
    affectsEmployeeStatus: false,
    gender: null,
    ...over,
  }) as LeaveTypeDoc;

describe('officerLeaveTypeProblem (E-9)', () => {
  it('offers a plain day off drawn from the annual balance', () => {
    expect(officerLeaveTypeProblem(leaveType(), 'male')).toBeNull();
    expect(officerLeaveTypeProblem(leaveType({ code: 'CASUAL' }), 'female')).toBeNull();
  });

  it('offers a type that keeps its own balance', () => {
    const own = leaveType({ code: 'STUDY', balanceSource: 'self', balanceTypeId: null });
    expect(officerLeaveTypeProblem(own, 'male')).toBeNull();
  });

  it('refuses the annual balance itself, which is not a leave (L11)', () => {
    const annual = leaveType({ code: 'ANNUAL', balanceSource: 'self', balanceTypeId: null });
    expect(officerLeaveTypeProblem(annual, 'male')).toBe('balanceOnly');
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
