// How the leave screens word «البديل» (leave design §17), state by state, and the two conditions
// the request page reads.
import { describe, expect, it } from 'vitest';
import {
  LEAVE_SUBSTITUTE_STATES,
  type LeaveRequestStatus,
  type LeaveSubstituteState,
} from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import {
  candidateOptions,
  managerNamesSubstitute,
  readsAsSubstitute,
  substituteStateKey,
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
    const viewer = { mayAnswerSubstitute: false, mayAssignSubstitute: false };
    expect(readsAsSubstitute({ viewer: { ...viewer, as: 'substitute' } })).toBe(true);
    expect(readsAsSubstitute({ viewer: { ...viewer, as: 'reader' } })).toBe(false);
    expect(readsAsSubstitute({ viewer: null })).toBe(false);
  });
});

describe('a colleague in the pickers', () => {
  it('is named with their job and code', () => {
    const samir = { employeeId: 'e-2', code: '0010003', name: 'سمير علي' };
    const jobTitle = { ar: 'محاسب', en: 'Accountant' };
    expect(candidateOptions([{ ...samir, jobTitle }], 'en')).toEqual([
      { value: 'e-2', label: 'سمير علي — Accountant (0010003)' },
    ]);
    expect(candidateOptions([{ ...samir, jobTitle: null }], 'ar')).toEqual([
      { value: 'e-2', label: 'سمير علي (0010003)' },
    ]);
  });
});
