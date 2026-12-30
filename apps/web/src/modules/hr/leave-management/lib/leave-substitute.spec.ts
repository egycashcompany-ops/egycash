// How the leave screens word «البديل» (leave design §17), state by state, and the two conditions
// the request page reads.
import { describe, expect, it } from 'vitest';
import {
  LEAVE_SUBSTITUTE_STATES,
  type LeaveEligibilityDto,
  type LeaveRequestStatus,
  type LeaveSubstituteState,
} from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import {
  candidateHeading,
  candidateOptions,
  managerNamesSubstitute,
  readsAsSubstitute,
  substituteStateKey,
  substituteStep,
} from './leave-substitute';

const words = (status: LeaveRequestStatus, state: LeaveSubstituteState): string =>
  translate('ar', substituteStateKey({ status }, { state }));

const named = (status: LeaveRequestStatus, state: LeaveSubstituteState) => ({
  status,
  substitute: {
    state,
    employeeId: null,
    employeeCode: null,
    employeeName: null,
    comment: null,
    answeredAt: null,
  },
});

describe('where the substitute stands', () => {
  it('says each state while the request waits', () => {
    expect(LEAVE_SUBSTITUTE_STATES.map((state) => words('pendingManager', state))).toEqual([
      'لم يُحدَّد بعد',
      'بانتظار الرد',
      'تمت الموافقة',
      'تم الاعتذار',
      'بتعيين المدير',
    ]);
  });

  it('waits for nobody once the leave is decided', () => {
    for (const status of ['approved', 'active', 'completed', 'rejected', 'cancelled'] as const) {
      expect(words(status, 'pending')).toBe('دون رد');
      expect(words(status, 'missing')).toBe('لم يُحدَّد');
      expect(words(status, 'accepted')).toBe('تمت الموافقة');
    }
  });

  it('has every state in both languages', () => {
    for (const status of ['pendingManager', 'approved'] as const) {
      for (const state of LEAVE_SUBSTITUTE_STATES) {
        const key = substituteStateKey({ status }, { state });
        expect(translate('ar', key), key).not.toBe(key);
        expect(translate('en', key), key).not.toBe(key);
      }
    }
  });
});

describe('the manager names the substitute', () => {
  it('only on a waiting request with nobody named, or one whose colleague refused', () => {
    expect(managerNamesSubstitute(named('pendingManager', 'missing'))).toBe(true);
    expect(managerNamesSubstitute(named('pendingApproval', 'declined'))).toBe(true);
    for (const state of ['pending', 'accepted', 'assigned'] as const) {
      expect(managerNamesSubstitute(named('pendingManager', state))).toBe(false);
    }
    expect(managerNamesSubstitute(named('approved', 'declined'))).toBe(false);
    expect(managerNamesSubstitute({ status: 'pendingManager', substitute: null })).toBe(false);
  });
});

describe('the reader', () => {
  it('is the substitute only when the server says so', () => {
    const viewer = {
      mayDecide: false,
      mayAnswerSubstitute: false,
      mayAssignSubstitute: false,
      handsTo: null,
    };
    expect(readsAsSubstitute({ viewer: { ...viewer, as: 'substitute' } })).toBe(true);
    expect(readsAsSubstitute({ viewer: { ...viewer, as: 'reader' } })).toBe(false);
    expect(readsAsSubstitute({ viewer: null })).toBe(false);
  });
});

const ACCOUNTS = { ar: 'الحسابات', en: 'Accounts' };
const OPERATIONS = { ar: 'التشغيل', en: 'Operations' };
const samir = {
  employeeId: 'e-2',
  code: '0010003',
  name: 'سمير علي',
  jobTitle: { ar: 'محاسب', en: 'Accountant' },
  department: ACCOUNTS,
};
const hoda = { ...samir, employeeId: 'e-3', code: '0010004', name: 'هدى سعيد', jobTitle: null };

describe('a colleague in the pickers', () => {
  it('is named with their job and code', () => {
    expect(candidateOptions([samir, hoda], 'en')).toEqual([
      { value: 'e-2', label: 'سمير علي — Accountant (0010003)' },
      { value: 'e-3', label: 'هدى سعيد (0010004)' },
    ]);
  });

  it('stands under their department in the manager’s list', () => {
    const heading = candidateHeading([samir, { ...hoda, department: OPERATIONS }], 'ar');
    expect([heading('e-2'), heading('e-3'), heading('')]).toEqual([
      'الحسابات',
      'التشغيل',
      undefined,
    ]);
  });
});

describe('the request form', () => {
  const answered = (substitute: LeaveEligibilityDto['substitute']): LeaveEligibilityDto => ({
    days: 1,
    available: 10,
    balanceAfter: 9,
    violations: [],
    substitute,
  });
  const REGULAR = { code: 'REGULAR' };
  const step = (
    substitute: LeaveEligibilityDto['substitute'] | undefined,
    over: Partial<Parameters<typeof substituteStep>[0]> = {},
    state: { isLoading?: boolean; errorUpdateCount?: number } = {},
  ) =>
    substituteStep({
      type: REGULAR,
      preflight: {
        data: substitute === undefined ? undefined : answered(substitute),
        isLoading: false,
        errorUpdateCount: 0,
        ...state,
      },
      chosenId: '',
      onBehalf: false,
      ...over,
    });

  it('waits for the employee’s choice, and not for HR’s', () => {
    expect(step({ candidates: [samir] }).blocks).toBe(true);
    expect(step({ candidates: [samir] }, { onBehalf: true }).blocks).toBe(false);
    expect(step({ candidates: [samir] }, { chosenId: 'e-2' })).toMatchObject({
      chosen: samir,
      blocks: false,
    });
  });

  it('drops a colleague chosen for other dates who is no longer free', () => {
    expect(step({ candidates: [hoda] }, { chosenId: 'e-2' })).toMatchObject({
      chosen: undefined,
      blocks: true,
    });
  });

  it('goes on with nobody free, and where nobody is asked for one', () => {
    expect(step({ candidates: [] }).blocks).toBe(false);
    expect(step(null)).toMatchObject({ candidates: null, blocks: false });
  });

  it('waits for the check, and says when it failed, on the leaves that may ask', () => {
    expect(step(undefined, {}, { isLoading: true })).toMatchObject({ blocks: true, failed: false });
    expect(step(undefined, {}, { errorUpdateCount: 1 })).toMatchObject({
      blocks: true,
      failed: true,
    });
    // Still said while the retry runs, and to HR filing for somebody too.
    expect(step(undefined, {}, { isLoading: true, errorUpdateCount: 1 }).failed).toBe(true);
    expect(step(undefined, { onBehalf: true }, { errorUpdateCount: 1 }).blocks).toBe(true);
    const sick = { type: { code: 'SICK' } };
    expect(step(undefined, sick, { isLoading: true }).blocks).toBe(false);
    expect(step(undefined, sick, { errorUpdateCount: 1 }).blocks).toBe(false);
  });
});
