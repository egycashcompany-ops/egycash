// What the leave request page shows of a request's approval, case by case (leave design §16.8,
// Web (a) to (f)): the manager and HR card is drawn with no trail, and beside the trail once HR's
// step exists; its heading and line mark a request the chain handed to HR. (g) is a status officer's
// leave, which the card shows with the officer's step. Who may decide is the server's answer
// (`hr-leave.spec.ts`, `leave-substitute-screens.spec.tsx`).
import { describe, expect, it } from 'vitest';
import {
  LEAVE_APPROVAL_STEP_NAMES,
  type ApprovalTrailDto,
  type LeaveRequestDto,
  type LeaveRequestViewerDto,
} from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import {
  decidedToast,
  handOverNames,
  showsDeskCard,
  showsHandedToHr,
  showsNoManager,
} from './leave-request-view';

/** Two rungs, the first approved and the second never reached, read by somebody on neither. */
const trail = (flags: Partial<ApprovalTrailDto> = {}): ApprovalTrailDto => ({
  requestType: 'hr.leave',
  workflowId: '64b000000000000000000001',
  steps: [
    {
      permissionKey: 'leave.approve',
      level: 'unit',
      label: null,
      outcome: 'approved',
      decidedBy: { id: '64b000000000000000000002', name: 'مدير الإدارة' },
      decidedAt: '2026-11-20T08:00:00.000Z',
      comment: null,
      overriddenWith: null,
    },
    {
      permissionKey: 'leave.approve',
      level: 'branch',
      label: null,
      outcome: 'pending',
      decidedBy: null,
      decidedAt: null,
      comment: null,
      overriddenWith: null,
    },
  ],
  currentStep: null,
  viewerMayDecide: false,
  viewerStep: null,
  viewerCovers: [],
  viewerMayOverride: false,
  ...flags,
});

const HR_DECISION = {
  step: 'hr' as const,
  deciderUserId: '64b000000000000000000003',
  decision: 'approved' as const,
  comment: null,
  at: '2026-11-21T08:00:00.000Z',
};

/** A request as the API sends it; `pendingStep` follows the status, as the mapper derives it. */
const leave = (over: Partial<LeaveRequestDto>): LeaveRequestDto => {
  const status = over.status ?? 'pendingHr';
  return {
    id: '64b000000000000000000010',
    employeeId: '64b000000000000000000011',
    employeeCode: 'E-0001',
    employeeName: 'موظف',
    branchId: null,
    departmentId: null,
    sectionId: null,
    typeId: '64b000000000000000000012',
    typeCode: 'REGULAR',
    status,
    startDate: '2026-12-02',
    endDate: '2026-12-02',
    halfDayStart: false,
    halfDayEnd: false,
    days: 1,
    reason: null,
    attachments: [],
    approvals: [],
    pendingStep: status === 'pendingManager' ? 'manager' : status === 'pendingHr' ? 'hr' : null,
    approvalTrail: null,
    actualReturnDate: null,
    statusDriveOutcome: null,
    cancelReason: null,
    recordedBy: null,
    substitute: null,
    viewer: null,
    createdBy: '64b000000000000000000013',
    version: 1,
    createdAt: '2026-11-19T08:00:00.000Z',
    updatedAt: '2026-11-20T08:00:00.000Z',
    ...over,
  };
};

describe('(a) a request the chain decides', () => {
  it('draws no manager and HR card', () => {
    const onChain = leave({
      status: 'pendingApproval',
      approvalTrail: trail({ currentStep: 1, viewerMayDecide: true }),
    });
    expect(showsDeskCard(onChain)).toBe(false);
    expect(showsHandedToHr(onChain)).toBe(false);
  });
});

describe('(b) a request the chain handed to HR’s step', () => {
  it('draws the card beside the trail with its own heading and line', () => {
    const handed = leave({ status: 'pendingHr', approvalTrail: trail() });
    expect(handed.pendingStep).toBe('hr');
    expect(showsDeskCard(handed)).toBe(true);
    expect(showsHandedToHr(handed)).toBe(true);
  });
});

describe('(c) a handed-over request after HR decided it', () => {
  it('keeps the card and its line', () => {
    const decided = leave({ status: 'approved', approvalTrail: trail(), approvals: [HR_DECISION] });
    expect(showsDeskCard(decided)).toBe(true);
    expect(showsHandedToHr(decided)).toBe(true);
  });
});

describe('(d) a request moved to HR’s step with no engine entries, so with no trail', () => {
  it('draws the card without the line', () => {
    const moved = leave({ status: 'pendingHr', approvalTrail: null });
    expect(showsDeskCard(moved)).toBe(true);
    expect(showsHandedToHr(moved)).toBe(false);
  });
});

describe('(e) a request off the chain with a trail and no HR decision', () => {
  it('shows the chain alone, a handed-over request cancelled before HR decided included', () => {
    for (const status of ['approved', 'rejected', 'cancelled'] as const) {
      const done = leave({ status, approvalTrail: trail() });
      expect(showsDeskCard(done)).toBe(false);
      expect(showsHandedToHr(done)).toBe(false);
    }
  });
});

describe('(f) a request on the manager and HR path from submission', () => {
  it('draws the card without the line', () => {
    for (const status of ['pendingManager', 'pendingHr'] as const) {
      const routed = leave({ status, approvalTrail: null });
      expect(showsDeskCard(routed)).toBe(true);
      expect(showsHandedToHr(routed)).toBe(false);
    }
  });
});

describe('(g) a leave a status officer recorded (status officers design §4.6)', () => {
  it('draws the card with the officer’s step, and is no handed-over request', () => {
    const recorded = leave({
      status: 'completed',
      recordedBy: 'statusOfficer',
      approvals: [{ ...HR_DECISION, step: 'officer', comment: null }],
    });
    expect(recorded.pendingStep).toBeNull();
    expect(showsDeskCard(recorded)).toBe(true);
    expect(showsHandedToHr(recorded)).toBe(false);
  });

  it('names every approval step in both languages — the card renders `leave.step.<step>`', () => {
    expect([...LEAVE_APPROVAL_STEP_NAMES]).toContain('officer');
    for (const step of LEAVE_APPROVAL_STEP_NAMES) {
      const key = `leave.step.${step}`;
      expect(translate('en', key), key).not.toBe(key);
      expect(translate('ar', key), key).not.toBe(key);
      expect(translate('ar', key), key).not.toBe(translate('en', key));
    }
    expect(translate('ar', 'leave.step.officer')).toBe('مسؤول المواقف');
    expect(translate('en', 'leave.step.officer')).toBe('Status officer');
  });
});

describe('(h) the colleague named as the substitute (leave design §17)', () => {
  it('is shown no approvals, though the request waits', () => {
    const asked = leave({
      status: 'pendingManager',
      viewer: {
        as: 'substitute',
        mayDecide: false,
        mayAnswerSubstitute: true,
        mayAssignSubstitute: false,
        handsTo: null,
      },
    });
    expect(showsDeskCard(asked)).toBe(false);
    const reader = leave({
      status: 'pendingManager',
      viewer: {
        as: 'reader',
        mayDecide: true,
        mayAnswerSubstitute: false,
        mayAssignSubstitute: true,
        handsTo: null,
      },
    });
    expect(showsDeskCard(reader)).toBe(true);
  });
});

describe('(i) a request HR may hand to the manager (leave design §18)', () => {
  const read = (handsTo: LeaveRequestViewerDto['handsTo']): LeaveRequestDto =>
    leave({
      status: 'pendingHr',
      viewer: {
        as: 'reader',
        mayDecide: true,
        mayAnswerSubstitute: false,
        mayAssignSubstitute: false,
        handsTo,
      },
    });
  const nadia = { ar: 'نادية رمزي', en: 'Nadia Ramzy' };

  it('names who would receive it, in the reader’s language', () => {
    expect(handOverNames(read([nadia]), 'ar')).toBe('نادية رمزي');
    expect(handOverNames(read([nadia, { ar: 'سامي فؤاد', en: '' }]), 'en')).toBe(
      'Nadia Ramzy, سامي فؤاد',
    );
    expect(showsNoManager(read([nadia]))).toBe(false);
  });

  it('says that nobody is the manager, and only to whoever would hand it over', () => {
    expect(handOverNames(read([]), 'ar')).toBeNull();
    expect(showsNoManager(read([]))).toBe(true);
    for (const request of [read(null), leave({ status: 'pendingHr' })]) {
      expect(handOverNames(request, 'ar')).toBeNull();
      expect(showsNoManager(request)).toBe(false);
    }
  });
});

describe('the toast after a decision', () => {
  it('says where the request went when somebody else decides next, in both languages', () => {
    expect(decidedToast('pendingHr').detail).toBe('leave.decided.toHr');
    expect(decidedToast('pendingApproval').detail).toBe('leave.decided.toNextStep');
    for (const status of ['pendingHr', 'pendingApproval', 'approved', 'rejected'] as const) {
      const { title, detail } = decidedToast(status);
      for (const key of [title, ...(detail === null ? [] : [detail])]) {
        for (const locale of ['ar', 'en'] as const) expect(translate(locale, key)).not.toBe(key);
      }
    }
  });

  it('says approved for a leave already under way or over by the time it is approved', () => {
    for (const status of ['approved', 'active', 'completed'] as const) {
      expect(decidedToast(status)).toEqual({ title: 'leave.decided.approved', detail: null });
    }
    expect(decidedToast('rejected')).toEqual({ title: 'leave.decided.rejected', detail: null });
  });
});
