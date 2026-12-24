// Which actions ask about an employee's people, where they would put the employee, and the answer they
// carry (P-ORG-4 §4.5). The rules of the move itself are the engine's, mirrored here for the question.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { EMPLOYEE_ACTION_TYPES } from '@ecms/contracts';
import {
  concernsReports,
  movesEmployee,
  placeAfter,
  placeOf,
  reportsChoiceOf,
  samePlace,
} from './manager-move';

const id = (n: number): string => String(n).padStart(24, '0');
const oid = (n: number): Types.ObjectId => new Types.ObjectId(id(n));
const employee = (
  over: { sectionId?: Types.ObjectId | null; operatingBranchId?: Types.ObjectId } = {},
) =>
  ({
    employment: { jobTitleId: oid(1) },
    departmentId: oid(2),
    sectionId: oid(3),
    branchId: oid(4),
    operatingBranchId: oid(4),
    ...over,
  }) as unknown as Parameters<typeof placeOf>[0];
const now = { jobTitleId: id(1), departmentId: id(2), sectionId: id(3), branchId: id(4) };

describe('which actions concern the people under somebody', () => {
  it('is every move and every way of leaving, and no other', () => {
    expect(EMPLOYEE_ACTION_TYPES.filter(concernsReports)).toEqual([
      'probationFail',
      'promotion',
      'transfer',
      'resignation',
      'termination',
      'endOfContract',
      'retirement',
      'death',
      'operatingBranchChange',
    ]);
    expect(EMPLOYEE_ACTION_TYPES.filter(movesEmployee)).toEqual([
      'promotion',
      'transfer',
      'operatingBranchChange',
    ]);
  });
});

describe('where the action puts them', () => {
  it('is nowhere for somebody who leaves', () => {
    expect(placeAfter(employee(), 'resignation', {})).toBeNull();
    expect(placeAfter(employee(), 'probationFail', {})).toBeNull();
  });

  it('is the new job for a promotion, and nothing else moves', () => {
    expect(placeAfter(employee(), 'promotion', { jobTitleId: id(9) })).toEqual({
      ...now,
      jobTitleId: id(9),
    });
  });

  it('is what a transfer names; another department drops the section it does not name', () => {
    expect(placeAfter(employee(), 'transfer', { jobTitleId: id(9) })).toEqual({
      ...now,
      jobTitleId: id(9),
    });
    expect(placeAfter(employee(), 'transfer', { sectionId: null })).toEqual({
      ...now,
      sectionId: null,
    });
    expect(placeAfter(employee(), 'transfer', { departmentId: id(8) })).toEqual({
      ...now,
      departmentId: id(8),
      sectionId: null,
    });
    expect(
      placeAfter(employee(), 'transfer', {
        branchId: id(7),
        departmentId: id(8),
        sectionId: id(6),
      }),
    ).toEqual({ ...now, departmentId: id(8), sectionId: id(6), branchId: id(7) });
  });

  it('keeps a secondment through a transfer that does not change the appointment branch', () => {
    const seconded = employee({ operatingBranchId: oid(5) });
    expect(placeAfter(seconded, 'transfer', { branchId: id(4), sectionId: null })?.branchId).toBe(
      id(5),
    );
    expect(placeAfter(seconded, 'transfer', { branchId: id(7) })?.branchId).toBe(id(7));
  });

  it('is the operating branch, or the appointment branch again for null', () => {
    const seconded = employee({ operatingBranchId: oid(5) });
    expect(
      placeAfter(seconded, 'operatingBranchChange', { operatingBranchId: id(7) })?.branchId,
    ).toBe(id(7));
    expect(
      placeAfter(seconded, 'operatingBranchChange', { operatingBranchId: null })?.branchId,
    ).toBe(id(4));
  });

  it('is the same place only when all four are', () => {
    expect(samePlace(now, placeOf(employee()))).toBe(true);
    expect(samePlace(now, placeOf(employee({ sectionId: null })))).toBe(false);
    expect(samePlace(now, placeOf(employee({ operatingBranchId: oid(5) })))).toBe(false);
  });
});

describe('the answer an action carries', () => {
  it('reads the three answers, and the exit’s older shape', () => {
    expect(reportsChoiceOf({ reports: { follow: true } })).toEqual({ kind: 'follow' });
    expect(reportsChoiceOf({ reports: { leaveVacant: true } })).toEqual({ kind: 'vacant' });
    const upper = 'ABCDEF0123456789ABCDEF01';
    expect(reportsChoiceOf({ reports: { toEmployeeId: upper } })).toEqual({
      kind: 'employee',
      employeeId: upper.toLowerCase(),
    });
    expect(reportsChoiceOf({ directReports: { reassignToEmployeeId: id(1) } })).toEqual({
      kind: 'employee',
      employeeId: id(1),
    });
    expect(reportsChoiceOf({ directReports: { leaveUnassigned: true } })).toEqual({
      kind: 'vacant',
    });
    expect(reportsChoiceOf({})).toBeNull();
  });
});
