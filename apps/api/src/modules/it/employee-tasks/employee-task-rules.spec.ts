// The step and manager rules (design §5.3) — every move, every refusal, and the return's list.
import { describe, expect, it } from 'vitest';
import {
  ErrorCodes,
  IT_EMPLOYEE_TASK_REPORTABLE_STEPS,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskStep,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import {
  applyCancel,
  applyConfirm,
  applyReturn,
  applyStep,
  assertImageRoom,
  assertMayRemoveImage,
  assertOpen,
  assertUploader,
  imageCapOf,
  planAssignees,
  withinUploadWindow,
  type RuleAssignee,
} from './employee-task-rules';

const A = '64a000000000000000000001';
const B = '64a000000000000000000002';
const C = '64a000000000000000000003';
const CREATOR = '64a000000000000000000009';
const AT = new Date('2026-12-07T10:00:00.000Z');

const person = (userId: string, step: ItEmployeeTaskStep = 'pending'): RuleAssignee => ({
  userId,
  step,
  note: null,
  stepAt: null,
});

const taskOf = (status: ItEmployeeTaskStatus, ...assignees: RuleAssignee[]) => ({
  status,
  assignees,
});

/** The code a refusal carries, and its HTTP status. */
const refusal = (run: () => unknown): { code: string; status: number } => {
  try {
    run();
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, status: error.httpStatus };
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('an assignee’s step', () => {
  it.each(IT_EMPLOYEE_TASK_REPORTABLE_STEPS)(
    'moves to %s from any step, and is stamped',
    (step) => {
      for (const from of ['pending', 'received', 'working', 'postponed', 'finished'] as const) {
        const outcome = applyStep(
          taskOf('new', person(A, from), person(B)),
          A,
          { step, note: 'لأن الجهاز لم يصل' },
          AT,
        );
        expect(outcome.fromStep).toBe(from);
        expect(outcome.toStep).toBe(step);
        const mine = outcome.assignees.find((assignee) => assignee.userId === A);
        expect(mine?.step).toBe(step);
        expect(mine?.stepAt).toBe(AT);
        // Nobody else moves.
        expect(outcome.assignees.find((assignee) => assignee.userId === B)?.step).toBe('pending');
      }
    },
  );

  it('derives the status again after every step (§2.2)', () => {
    const two = (a: ItEmployeeTaskStep, b: ItEmployeeTaskStep) =>
      taskOf('new', person(A, a), person(B, b));
    expect(applyStep(two('pending', 'pending'), A, { step: 'received' }, AT).to).toBe('received');
    expect(applyStep(two('pending', 'postponed'), A, { step: 'working' }, AT).to).toBe(
      'inProgress',
    );
    expect(applyStep(two('pending', 'finished'), A, { step: 'postponed', note: 'x' }, AT).to).toBe(
      'postponed',
    );
    expect(applyStep(two('pending', 'pending'), A, { step: 'finished' }, AT).to).toBe('inProgress');
    expect(applyStep(two('working', 'finished'), A, { step: 'finished' }, AT).to).toBe(
      'awaitingConfirmation',
    );
    expect(applyStep(taskOf('new', person(A)), A, { step: 'finished' }, AT)).toMatchObject({
      from: 'new',
      to: 'awaitingConfirmation',
    });
  });

  it('postponing needs a reason; finishing takes an optional note', () => {
    const task = taskOf('new', person(A));
    expect(refusal(() => applyStep(task, A, { step: 'postponed' }, AT))).toEqual({
      code: ErrorCodes.IT_EMPLOYEE_TASK_NOTE_REQUIRED,
      status: 422,
    });
    expect(refusal(() => applyStep(task, A, { step: 'postponed', note: '   ' }, AT)).code).toBe(
      ErrorCodes.IT_EMPLOYEE_TASK_NOTE_REQUIRED,
    );
    expect(applyStep(task, A, { step: 'postponed', note: ' ينتظر قطعة ' }, AT).note).toBe(
      'ينتظر قطعة',
    );
    expect(applyStep(task, A, { step: 'finished' }, AT).note).toBeNull();
    expect(applyStep(task, A, { step: 'finished', note: 'تم' }, AT).note).toBe('تم');
  });

  it('only an assignee reports a step (403), and never on a closed task (422)', () => {
    expect(refusal(() => applyStep(taskOf('new', person(A)), B, { step: 'received' }, AT))).toEqual(
      { code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNEE, status: 403 },
    );
    for (const status of ['confirmed', 'cancelled'] as const) {
      expect(
        refusal(() => applyStep(taskOf(status, person(A, 'finished')), A, { step: 'working' }, AT)),
      ).toEqual({ code: ErrorCodes.IT_EMPLOYEE_TASK_CLOSED, status: 422 });
    }
  });
});

describe('a manager’s actions', () => {
  const awaiting = () =>
    taskOf('awaitingConfirmation', person(A, 'finished'), person(B, 'finished'));

  it('confirms only from awaitingConfirmation', () => {
    expect(() => applyConfirm(awaiting())).not.toThrow();
    for (const status of ['new', 'received', 'inProgress', 'postponed'] as const) {
      expect(refusal(() => applyConfirm({ status }))).toEqual({
        code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_AWAITING,
        status: 422,
      });
    }
    for (const status of ['confirmed', 'cancelled'] as const) {
      expect(refusal(() => applyConfirm({ status })).code).toBe(ErrorCodes.IT_EMPLOYEE_TASK_CLOSED);
    }
  });

  it('returns every finished assignee by default', () => {
    const outcome = applyReturn(awaiting(), undefined, AT);
    expect(outcome.returned.map((assignee) => assignee.userId)).toEqual([A, B]);
    expect(outcome.assignees.every((assignee) => assignee.step === 'working')).toBe(true);
    expect(outcome.to).toBe('inProgress');
  });

  it('returns only the assignees named, the others staying finished', () => {
    const outcome = applyReturn(awaiting(), [B], AT);
    expect(outcome.returned.map((assignee) => assignee.userId)).toEqual([B]);
    expect(outcome.assignees.find((assignee) => assignee.userId === A)?.step).toBe('finished');
    expect(outcome.assignees.find((assignee) => assignee.userId === B)).toMatchObject({
      step: 'working',
      note: null,
      stepAt: AT,
    });
    expect(outcome).toMatchObject({ from: 'awaitingConfirmation', to: 'inProgress' });
  });

  it('refuses a return naming someone who is not a finished assignee (400)', () => {
    expect(refusal(() => applyReturn(awaiting(), [C], AT))).toEqual({
      code: ErrorCodes.VALIDATION_FAILED,
      status: 400,
    });
  });

  it('refuses a return before everyone finished, or on a closed task', () => {
    const open = taskOf('inProgress', person(A, 'finished'), person(B, 'working'));
    expect(refusal(() => applyReturn(open, [A], AT)).code).toBe(
      ErrorCodes.IT_EMPLOYEE_TASK_NOT_AWAITING,
    );
    expect(refusal(() => applyReturn({ ...awaiting(), status: 'confirmed' }, [A], AT)).code).toBe(
      ErrorCodes.IT_EMPLOYEE_TASK_CLOSED,
    );
  });

  it('cancels from any status but the two final ones', () => {
    for (const status of [
      'new',
      'received',
      'inProgress',
      'postponed',
      'awaitingConfirmation',
    ] as const) {
      expect(() => applyCancel({ status })).not.toThrow();
    }
    for (const status of ['confirmed', 'cancelled'] as const) {
      expect(refusal(() => applyCancel({ status })).code).toBe(ErrorCodes.IT_EMPLOYEE_TASK_CLOSED);
      expect(refusal(() => assertOpen({ status })).status).toBe(422);
    }
  });
});

describe('an edit’s assignee list', () => {
  it('works out who joins, who leaves and who stays', () => {
    const plan = planAssignees([person(A, 'working'), person(B, 'finished')], [B, C], {
      callerId: CREATOR,
      creatorId: CREATOR,
    });
    expect(plan.added).toEqual([C]);
    expect(plan.removed.map((assignee) => assignee.userId)).toEqual([A]);
    expect(plan.kept).toEqual([person(B, 'finished')]);
  });

  it('lets the creator join their own task, and leave it (§14)', () => {
    const byCreator = { callerId: CREATOR, creatorId: CREATOR };
    const joined = planAssignees([person(A)], [A, CREATOR], byCreator);
    expect(joined.added).toEqual([CREATOR]);
    expect(joined.removed).toEqual([]);
    const left = planAssignees([person(A), person(CREATOR, 'working')], [A], byCreator);
    expect(left.added).toEqual([]);
    expect(left.removed.map((assignee) => assignee.userId)).toEqual([CREATOR]);
  });

  it('lets another manager add the creator, never themselves (§14)', () => {
    const byStandIn = { callerId: B, creatorId: CREATOR };
    expect(planAssignees([person(A)], [A, CREATOR], byStandIn).added).toEqual([CREATOR]);
    expect(refusal(() => planAssignees([person(A)], [A, B], byStandIn))).toEqual({
      code: ErrorCodes.IT_EMPLOYEE_TASK_SELF_ASSIGN,
      status: 422,
    });
    expect(
      refusal(() => planAssignees([person(A)], [B], { callerId: B, creatorId: null })).code,
    ).toBe(ErrorCodes.IT_EMPLOYEE_TASK_SELF_ASSIGN);
  });
});

describe('images', () => {
  const FIFTEEN = new Date(AT.getTime() + 15 * 60_000);
  const THIRTY_ONE = new Date(AT.getTime() + 31 * 60_000);

  it('are added by the post’s creator or the comment’s author only', () => {
    expect(() => assertUploader({ ownerId: A, callerId: A, commentId: null })).not.toThrow();
    expect(refusal(() => assertUploader({ ownerId: A, callerId: B, commentId: C }))).toEqual({
      code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_UPLOADER,
      status: 403,
    });
    expect(
      refusal(() => assertUploader({ ownerId: null, callerId: B, commentId: null })).code,
    ).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_UPLOADER);
  });

  it('within 30 minutes, under ten on the post and six on a comment, on an open task', () => {
    expect(withinUploadWindow(AT, FIFTEEN)).toBe(true);
    expect(withinUploadWindow(AT, THIRTY_ONE)).toBe(false);
    expect(imageCapOf(null)).toBe(10);
    expect(imageCapOf(C)).toBe(6);
    const room = (input: Partial<Parameters<typeof assertImageRoom>[0]>) => () =>
      assertImageRoom({
        task: { status: 'new' },
        madeAt: AT,
        count: 0,
        commentId: null,
        now: FIFTEEN,
        ...input,
      });
    expect(room({})).not.toThrow();
    expect(refusal(room({ now: THIRTY_ONE })).code).toBe(ErrorCodes.IT_EMPLOYEE_TASK_UPLOAD_WINDOW);
    expect(refusal(room({ count: 10 })).code).toBe(ErrorCodes.IT_EMPLOYEE_TASK_TOO_MANY_FILES);
    expect(room({ count: 9 })).not.toThrow();
    expect(refusal(room({ count: 6, commentId: C })).code).toBe(
      ErrorCodes.IT_EMPLOYEE_TASK_TOO_MANY_FILES,
    );
    expect(refusal(room({ task: { status: 'confirmed' } })).code).toBe(
      ErrorCodes.IT_EMPLOYEE_TASK_CLOSED,
    );
  });

  it('are removed by their poster or a manager while open, by a manager after close', () => {
    const may = (status: ItEmployeeTaskStatus, callerId: string, manages: boolean) => () =>
      assertMayRemoveImage({ task: { status }, uploadedBy: A, callerId, manages });
    expect(may('inProgress', A, false)).not.toThrow();
    expect(may('inProgress', B, true)).not.toThrow();
    expect(may('confirmed', B, true)).not.toThrow();
    expect(refusal(may('inProgress', B, false))).toEqual({
      code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_UPLOADER,
      status: 403,
    });
    expect(refusal(may('confirmed', A, false)).code).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_UPLOADER);
  });
});
