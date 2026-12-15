// The step and manager rules (design §5.3), pure: each takes the task as it is now and answers
// what the write is — or the refusal, as the shared errors the error handler turns into HTTP.
//
// An assignee moves between `received`, `working`, `postponed` and `finished`, in any order,
// while the task is open; nobody moves back to `pending`. A manager confirms or returns a task
// only once every assignee finished, cancels it from any open status, and edits it while open.
// Confirmed and cancelled are final. After every step the status is derived again.
import {
  ErrorCodes,
  IT_EMPLOYEE_TASK_POST_IMAGES_MAX,
  IT_EMPLOYEE_TASK_COMMENT_IMAGES_MAX,
  IT_EMPLOYEE_TASK_UPLOAD_WINDOW_MINUTES,
  deriveItEmployeeTaskStatus,
  isItEmployeeTaskClosed,
  type ItEmployeeTaskOpenStatus,
  type ItEmployeeTaskReportableStep,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskStep,
} from '@ecms/contracts';
import { AppError, BusinessRuleError, ValidationError } from '../../../shared/errors';

/** An id as stored (an ObjectId) or as sent (a string) — compared by its string form. */
export type RuleId = string | { toString(): string };

const same = (id: RuleId, other: string): boolean => String(id) === other;

/** One assignee as the rules see them; everything else is carried through untouched. */
export interface RuleAssignee {
  userId: RuleId;
  step: ItEmployeeTaskStep;
  note: string | null;
  stepAt: Date | null;
}

export interface RuleTask<A extends RuleAssignee = RuleAssignee> {
  status: ItEmployeeTaskStatus;
  assignees: readonly A[];
}

/** 403 with this feature's code — the caller lacks that role on this task. */
export const forbidden = (code: ErrorCode403, message: string): AppError =>
  new AppError(ErrorCodes[code], 403, message);

export type ErrorCode403 =
  | 'IT_EMPLOYEE_TASK_NOT_ASSIGNEE'
  | 'IT_EMPLOYEE_TASK_NOT_MANAGER'
  | 'IT_EMPLOYEE_TASK_NOT_PARTICIPANT'
  | 'IT_EMPLOYEE_TASK_NOT_UPLOADER'
  | 'IT_EMPLOYEE_TASK_OUT_OF_SCOPE';

/** 422 `IT_EMPLOYEE_TASK_CLOSED` for a confirmed or cancelled task: read-only from then on. */
export const assertOpen = (task: Pick<RuleTask, 'status'>): void => {
  if (isItEmployeeTaskClosed(task.status)) {
    throw new BusinessRuleError(
      `the task is ${task.status} and can no longer change`,
      ErrorCodes.IT_EMPLOYEE_TASK_CLOSED,
    );
  }
};

/** The status the steps derive — the contracts' rule, the only copy. */
export const derivedStatus = (
  assignees: readonly Pick<RuleAssignee, 'step'>[],
): ItEmployeeTaskOpenStatus =>
  deriveItEmployeeTaskStatus(assignees.map((assignee) => assignee.step));

/** What one step report writes. */
export interface StepOutcome<A extends RuleAssignee> {
  assignees: A[];
  from: ItEmployeeTaskStatus;
  to: ItEmployeeTaskStatus;
  fromStep: ItEmployeeTaskStep;
  toStep: ItEmployeeTaskReportableStep;
  note: string | null;
}

/**
 * An assignee reports their own step. Refusals, in order: not an assignee (403), the task closed
 * (422), postponed without a reason (422). `finished` takes an optional note; the others none is
 * required for, and a note sent with them is kept.
 */
export const applyStep = <A extends RuleAssignee>(
  task: RuleTask<A>,
  callerId: string,
  input: { step: ItEmployeeTaskReportableStep; note?: string | undefined },
  at: Date,
): StepOutcome<A> => {
  const mine = task.assignees.find((assignee) => same(assignee.userId, callerId));
  if (mine === undefined) {
    throw forbidden(
      'IT_EMPLOYEE_TASK_NOT_ASSIGNEE',
      'only an assignee of this task reports a step',
    );
  }
  assertOpen(task);
  const note = input.note === undefined || input.note.trim() === '' ? null : input.note.trim();
  if (input.step === 'postponed' && note === null) {
    throw new BusinessRuleError(
      'postponing a task needs a reason',
      ErrorCodes.IT_EMPLOYEE_TASK_NOTE_REQUIRED,
    );
  }
  const assignees = task.assignees.map((assignee) =>
    same(assignee.userId, callerId)
      ? { ...assignee, step: input.step, note, stepAt: at }
      : assignee,
  );
  return {
    assignees,
    from: task.status,
    to: derivedStatus(assignees),
    fromStep: mine.step,
    toStep: input.step,
    note,
  };
};

/** 422 `IT_EMPLOYEE_TASK_NOT_AWAITING` unless every assignee finished (and the task is open). */
const assertAwaiting = (task: Pick<RuleTask, 'status'>): void => {
  assertOpen(task);
  if (task.status !== 'awaitingConfirmation') {
    throw new BusinessRuleError(
      'a task is confirmed or returned once every assignee has finished',
      ErrorCodes.IT_EMPLOYEE_TASK_NOT_AWAITING,
    );
  }
};

/** Confirm: only from `awaitingConfirmation`, and final. */
export const applyConfirm = (task: Pick<RuleTask, 'status'>): void => {
  assertAwaiting(task);
};

/** What a return writes: the named assignees back to `working`, and the status derived again. */
export interface ReturnOutcome<A extends RuleAssignee> {
  assignees: A[];
  returned: A[];
  from: ItEmployeeTaskStatus;
  to: ItEmployeeTaskStatus;
}

/**
 * Return («لم تنتهِ — إعادة»): from `awaitingConfirmation`, the assignees named — by default every
 * finished one — back to `working`. An id that is not a finished assignee of this task is a 400:
 * the request names someone it cannot be about.
 */
export const applyReturn = <A extends RuleAssignee>(
  task: RuleTask<A>,
  assigneeUserIds: readonly string[] | undefined,
  at: Date,
): ReturnOutcome<A> => {
  assertAwaiting(task);
  const finished = task.assignees.filter((assignee) => assignee.step === 'finished');
  const named =
    assigneeUserIds === undefined
      ? finished.map((assignee) => String(assignee.userId))
      : [...new Set(assigneeUserIds)];
  const unknown = named.filter((id) => !finished.some((assignee) => same(assignee.userId, id)));
  if (unknown.length > 0) {
    throw new ValidationError(
      unknown.map((id) => ({
        field: 'assigneeUserIds',
        code: 'INVALID',
        message: `${id} is not a finished assignee of this task`,
      })),
    );
  }
  const isNamed = (assignee: A): boolean => named.includes(String(assignee.userId));
  const assignees = task.assignees.map((assignee) =>
    isNamed(assignee)
      ? { ...assignee, step: 'working' as const, note: null, stepAt: at }
      : assignee,
  );
  return {
    assignees,
    returned: assignees.filter(isNamed),
    from: task.status,
    to: derivedStatus(assignees),
  };
};

/** Cancel: from any status but the two final ones. */
export const applyCancel = (task: Pick<RuleTask, 'status'>): void => {
  assertOpen(task);
};

/** How an edit's whole new list of assignees differs from the current one. */
export interface AssigneePlan<A extends { userId: RuleId }> {
  /** The ids that join: each must pass "Choosing assignees" (§5.2) at the time of the edit. */
  added: string[];
  /** The people who leave: their thread rows stay. */
  removed: A[];
  /** The people who stay, as they are — even if they have moved since. */
  kept: A[];
}

/**
 * An edit's assignee list is the WHOLE new list: who joins, who leaves and who stays. The creator
 * may be among them (§14). Only the creator adds themselves: another manager who joined the task
 * would no longer manage it — an assignee never does, unless they are its creator — so they could
 * neither undo the edit nor confirm the task (422 `IT_EMPLOYEE_TASK_SELF_ASSIGN`). The schema
 * already refuses an empty list, more than twenty and the same person twice.
 */
export const planAssignees = <A extends { userId: RuleId }>(
  current: readonly A[],
  next: readonly string[],
  by: { callerId: string; creatorId: string | null },
): AssigneePlan<A> => {
  const wanted = new Set(next);
  const added = next.filter((id) => !current.some((assignee) => same(assignee.userId, id)));
  if (by.callerId !== by.creatorId && added.includes(by.callerId)) {
    throw new BusinessRuleError(
      "only the task's creator gives it to themselves",
      ErrorCodes.IT_EMPLOYEE_TASK_SELF_ASSIGN,
    );
  }
  return {
    added,
    removed: current.filter((assignee) => !wanted.has(String(assignee.userId))),
    kept: current.filter((assignee) => wanted.has(String(assignee.userId))),
  };
};

const WINDOW_MS = IT_EMPLOYEE_TASK_UPLOAD_WINDOW_MINUTES * 60 * 1000;

/** The images a post or one comment may hold (design §7.1). */
export const imageCapOf = (commentId: string | null): number =>
  commentId === null ? IT_EMPLOYEE_TASK_POST_IMAGES_MAX : IT_EMPLOYEE_TASK_COMMENT_IMAGES_MAX;

/** Whether the post or comment made at `madeAt` still takes images at `now`. */
export const withinUploadWindow = (madeAt: Date, now: Date): boolean =>
  now.getTime() - madeAt.getTime() <= WINDOW_MS;

/**
 * Who adds images: to the post its creator, to a comment its author (403
 * `IT_EMPLOYEE_TASK_NOT_UPLOADER` for anyone else's).
 */
export const assertUploader = (input: {
  /** The post's creator, or the comment's author. */
  ownerId: string | null;
  callerId: string;
  commentId: string | null;
}): void => {
  if (input.ownerId !== null && input.ownerId === input.callerId) return;
  throw forbidden(
    'IT_EMPLOYEE_TASK_NOT_UPLOADER',
    input.commentId === null
      ? "only the task's creator adds images to the post"
      : "only the comment's author adds images to it",
  );
};

/**
 * The rest of the image rules that hold before a byte is stored, in the design's order — the task
 * open, the 30-minute window, the cap (422 each). Every image ever added counts towards the cap, a
 * removed one included: the cap bounds what one person can add to one post or comment (§9).
 */
export const assertImageRoom = (input: {
  task: Pick<RuleTask, 'status'>;
  /** When the post or the comment was made. */
  madeAt: Date;
  /** Images already on that post or comment. */
  count: number;
  commentId: string | null;
  now: Date;
}): void => {
  assertOpen(input.task);
  if (!withinUploadWindow(input.madeAt, input.now)) {
    throw new BusinessRuleError(
      `images are added within ${IT_EMPLOYEE_TASK_UPLOAD_WINDOW_MINUTES} minutes of posting`,
      ErrorCodes.IT_EMPLOYEE_TASK_UPLOAD_WINDOW,
    );
  }
  const cap = imageCapOf(input.commentId);
  if (input.count >= cap) {
    throw new BusinessRuleError(
      input.commentId === null
        ? `a task's post holds at most ${cap} images`
        : `a comment holds at most ${cap} images`,
      ErrorCodes.IT_EMPLOYEE_TASK_TOO_MANY_FILES,
    );
  }
};

/**
 * Who may remove an image: on an open task its poster or a manager; on a closed one a manager only
 * (a sensitive image may be noticed late). 403 `IT_EMPLOYEE_TASK_NOT_UPLOADER` otherwise.
 */
export const assertMayRemoveImage = (input: {
  task: Pick<RuleTask, 'status'>;
  uploadedBy: string;
  callerId: string;
  manages: boolean;
}): void => {
  if (input.manages) return;
  if (input.uploadedBy === input.callerId && !isItEmployeeTaskClosed(input.task.status)) return;
  throw forbidden(
    'IT_EMPLOYEE_TASK_NOT_UPLOADER',
    isItEmployeeTaskClosed(input.task.status)
      ? 'on a closed task only a manager removes an image'
      : 'an image is removed by whoever posted it, or by a manager',
  );
};
