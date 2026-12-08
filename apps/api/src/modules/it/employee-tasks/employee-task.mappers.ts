// The wire shapes of «مهمات الموظفين» (design §7.2), and the reader's `abilities` — worked out here,
// on the server that holds the reach data, so the web never works out coverage itself.
import {
  IT_EMPLOYEE_TASK_POST_IMAGES_MAX,
  isItEmployeeTaskClosed,
  type ItEmployeeTaskAbilitiesDto,
  type ItEmployeeTaskCardDto,
  type ItEmployeeTaskClosingDto,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskThreadEntryDto,
  type LocalizedString,
} from '@ecms/contracts';
import { type AuthContext } from '../../../shared/types';
import { isAssigneeOf, managedFacts, managesTask } from './employee-task-coverage';
import { withinUploadWindow } from './employee-task-rules';
import { type ItEmployeeTaskDoc, type ItEmployeeTaskEventDoc } from './employee-task.model';

const iso = (date: Date): string => date.toISOString();
const isoOrNull = (date: Date | null): string | null => (date === null ? null : iso(date));
const idOrNull = (id: unknown): string | null =>
  id === null || id === undefined ? null : String(id);
const EMPTY_NAME: LocalizedString = { ar: '', en: '' };

/**
 * What the reader may do on this task:
 *   `report`        — an assignee, on an open task;
 *   `manage`        — a manager (§5.2) — edit, confirm, return, cancel, remove any image; a manager
 *                     still removes an image once the task closed, so this stays true then;
 *   `comment`       — a participant (creator, assignee, manager) on an open task;
 *   `confirm`       — a manager, once every assignee finished;
 *   `addPostImages` — the creator, on an open task, within the window and under the post's cap.
 */
export const abilitiesOf = (
  ctx: AuthContext,
  task: ItEmployeeTaskDoc,
  now: Date = new Date(),
): ItEmployeeTaskAbilitiesDto => {
  const facts = managedFacts(task);
  const open = !isItEmployeeTaskClosed(task.status);
  const assignee = isAssigneeOf(ctx, facts);
  const manage = managesTask(ctx, facts);
  const creator = facts.createdBy === ctx.userId;
  const postImages = task.images.filter((image) => image.commentId === null).length;
  return {
    report: assignee && open,
    manage,
    comment: open && (creator || assignee || manage),
    confirm: manage && task.status === 'awaitingConfirmation',
    addPostImages:
      creator &&
      open &&
      withinUploadWindow(task.createdAt, now) &&
      postImages < IT_EMPLOYEE_TASK_POST_IMAGES_MAX,
  };
};

const createdByOf = (task: ItEmployeeTaskDoc) => ({
  userId: idOrNull(task.createdBy) ?? '',
  name: task.createdByName,
});

/** One card on the board: slim — no description; assignees as id, name and step. */
export const toItEmployeeTaskCardDto = (
  ctx: AuthContext,
  task: ItEmployeeTaskDoc,
  now: Date = new Date(),
): ItEmployeeTaskCardDto => ({
  id: String(task._id),
  code: task.code,
  title: task.title,
  program: task.program === null ? null : { id: String(task.program.id), name: task.program.name },
  dueDate: task.dueDate,
  status: task.status,
  assignees: task.assignees.map((assignee) => ({
    userId: String(assignee.userId),
    name: assignee.name,
    step: assignee.step,
  })),
  createdBy: createdByOf(task),
  commentCount: task.commentCount,
  imageCount: task.images.filter((image) => image.removedAt === null).length,
  lastActivityAt: iso(task.lastActivityAt),
  abilities: abilitiesOf(ctx, task, now),
});

const closingOf = (
  by: unknown,
  name: LocalizedString | null,
  at: Date | null,
  note: string | null,
): ItEmployeeTaskClosingDto | null =>
  at === null
    ? null
    : { by: idOrNull(by) ?? '', name: name ?? EMPTY_NAME, at: iso(at), note: note ?? null };

/** The task: the card's fields and the rest of the post, with each assignee's `loginActive`. */
export const toItEmployeeTaskDto = (
  ctx: AuthContext,
  task: ItEmployeeTaskDoc,
  loginActive: ReadonlyMap<string, boolean>,
  now: Date = new Date(),
): ItEmployeeTaskDto => {
  const card = toItEmployeeTaskCardDto(ctx, task, now);
  return {
    ...card,
    version: task.__v,
    description: task.description ?? null,
    program:
      task.program === null
        ? null
        : {
            id: String(task.program.id),
            name: task.program.name,
            publisher: task.program.publisher,
          },
    creatorScope: task.creatorScope,
    assignees: task.assignees.map((assignee) => ({
      userId: String(assignee.userId),
      name: assignee.name,
      step: assignee.step,
      code: assignee.code,
      note: assignee.note,
      stepAt: isoOrNull(assignee.stepAt),
      loginActive: loginActive.get(String(assignee.userId)) ?? false,
    })),
    images: task.images.map((image) => ({
      fileId: String(image.fileId),
      commentId: idOrNull(image.commentId),
      fileName: image.fileName,
      mime: image.mime,
      size: image.size,
      uploadedBy: String(image.uploadedBy),
      uploadedAt: iso(image.uploadedAt),
      removed: image.removedAt !== null,
    })),
    confirmed: closingOf(
      task.confirmedBy,
      task.confirmedByName,
      task.confirmedAt,
      task.confirmNote,
    ),
    cancelled: closingOf(task.cancelledBy, task.cancelledByName, task.cancelledAt, task.cancelNote),
    createdAt: iso(task.createdAt),
  };
};

/** One row of the thread. */
export const toItEmployeeTaskThreadEntryDto = (
  row: ItEmployeeTaskEventDoc,
): ItEmployeeTaskThreadEntryDto => ({
  id: String(row._id),
  type: row.type,
  at: iso(row.at),
  actor:
    row.actorUserId === null
      ? null
      : {
          userId: String(row.actorUserId),
          name: row.actorNames ?? { ar: row.actorName, en: row.actorName },
        },
  assignee:
    row.assigneeUserId === null
      ? null
      : { userId: String(row.assigneeUserId), name: row.assigneeNames ?? EMPTY_NAME },
  fromStep: row.fromStep ?? null,
  toStep: row.toStep ?? null,
  body: row.body ?? null,
  note: row.notes ?? null,
  fileId: idOrNull(row.fileId),
});
