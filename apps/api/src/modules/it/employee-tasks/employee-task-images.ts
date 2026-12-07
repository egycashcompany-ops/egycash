// The screenshots of «مهمات الموظفين» (design §7.3): the file CATEGORY, the AUTHORIZER (ADR-023), and
// the three things IT's own routes do with an image — add one, read one, remove one.
//
// Every image is a private platform file owned by `{ it, employeeTask, <task id> }`, on the post or
// in a comment (`images[].commentId`). The task holds the link; Files holds the bytes.
//
// ONE IMAGE PER REQUEST, through IT's single-file intake (`signedCopyUpload`), as vehicle checks
// do: every refusal runs before the file is stored, and one conditional `$push` links it only if
// the task is still open, this `clientFileId` is new and the post or comment is under its cap — so
// racing uploads never exceed it. When the `$push` matches nothing the stored file is WITHDRAWN.
//
// THE AUTHORIZER IS TOLD THE TASK, NOT THE FILE, so it cannot check one image's poster itself.
// That is why IT's removal route checks the poster, marks the image removed, and only then deletes
// the file; and the authorizer's `delete` accepts a manager, or a pending removal by the caller —
// an entry with `removedBy` = the caller whose file is still live. The platform's own file
// endpoints ask the same questions, so a reader cannot remove someone else's image there either.
//
// One more delete the design's two do not cover: the WITHDRAWAL of an upload whose `$push` lost a
// race, by an uploader who need not manage the task (a comment's author). It is allowed only inside
// this file's own withdrawal call — an async-local mark set around that one `softDelete` and seen
// by nothing else, so no platform route can ever ride it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { Types } from 'mongoose';
import {
  IT_EMPLOYEE_TASK_ASSIGN,
  IT_EMPLOYEE_TASK_IMAGE_FILE_CATEGORY,
  IT_EMPLOYEE_TASK_IMAGE_MAX_MB,
  IT_EMPLOYEE_TASK_IMAGE_MIME_TYPES,
  IT_EMPLOYEE_TASK_VIEW,
  isItEmployeeTaskClosed,
  type CreateFileCategory,
  type ItEmployeeTaskImageFields,
} from '@ecms/contracts';
import {
  fileCategoryService,
  fileService,
  type FileEntityAuthorizer,
  type UploadedBinary,
} from '../../../platform/files';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { logger } from '../../../infrastructure/logging/logger';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { hasPermission, type AuthContext } from '../../../shared/types';
import { isAssigneeOf, managedFacts, managesTask } from './employee-task-coverage';
import { type ItEmployeeTaskDoc, type ItEmployeeTaskImageSub } from './employee-task.model';
import {
  itEmployeeTaskEventRepository,
  itEmployeeTaskRepository,
} from './employee-task.repository';
import {
  assertImageRoom,
  assertMayRemoveImage,
  assertUploader,
  imageCapOf,
} from './employee-task-rules';
import { actorNamesOf } from './employee-task-people';

const EMPLOYEE_TASK_IMAGE_CATEGORY: CreateFileCategory = {
  key: IT_EMPLOYEE_TASK_IMAGE_FILE_CATEGORY,
  name: { ar: 'صور مهمات الموظفين', en: 'Employee task images' },
  allowedMimeTypes: [...IT_EMPLOYEE_TASK_IMAGE_MIME_TYPES],
  maxSizeMb: IT_EMPLOYEE_TASK_IMAGE_MAX_MB,
  // Kept as long as their task, which has no expiry either.
  retentionDays: null,
};

let categoryId: Promise<string> | null = null;

/**
 * Idempotent: the category is created the first time an image asks for it, by
 * `vehicleCheckPhotoCategory()`'s rule — the PROMISE is kept, so images arriving together on a
 * fresh process share one `ensure`, and a failure is forgotten so the next image tries again.
 */
export const employeeTaskImageCategory = (): Promise<string> => {
  categoryId ??= fileCategoryService.ensure(EMPLOYEE_TASK_IMAGE_CATEGORY).then(
    (category) => String(category._id),
    (error: unknown) => {
      categoryId = null;
      throw error;
    },
  );
  return categoryId;
};

/** Set only around one withdrawal of the caller's own unlinked upload (see the header). */
const withdrawing = new AsyncLocalStorage<{ taskId: string; userId: string }>();

const isWithdrawing = (ctx: AuthContext, taskId: string): boolean => {
  const mark = withdrawing.getStore();
  return mark !== undefined && mark.taskId === taskId && mark.userId === ctx.userId;
};

/** Is one of the caller's removed images still a live file — a removal IT's route has under way? */
const pendingRemovalBy = async (ctx: AuthContext, task: ItEmployeeTaskDoc): Promise<boolean> => {
  const mine = task.images.filter(
    (image) =>
      image.removedAt !== null &&
      image.removedBy !== null &&
      String(image.removedBy) === ctx.userId,
  );
  for (const image of mine) {
    try {
      await fileService.getById(String(image.fileId), undefined, ctx);
      return true;
    } catch {
      // Deleted already (or unreadable): not pending.
    }
  }
  return false;
};

/**
 * `read` — the caller may open the task (the read rule, §5.1);
 * `write` — the caller is a participant (creator, assignee, manager) and the task is open;
 * `delete` — the caller manages the task, or a removal of their own image is pending (above), or
 *            this file's own withdrawal of their unlinked upload is running.
 */
export const employeeTaskFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'employeeTask',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    if (
      !hasPermission(ctx, IT_EMPLOYEE_TASK_VIEW) &&
      !hasPermission(ctx, IT_EMPLOYEE_TASK_ASSIGN)
    ) {
      return false;
    }
    const task = await itEmployeeTaskRepository.findReadable(entityId, ctx);
    if (task === null) return false;
    if (intent === 'read') return true;
    const facts = managedFacts(task);
    const manages = managesTask(ctx, facts);
    if (intent === 'write') {
      const participant = facts.createdBy === ctx.userId || isAssigneeOf(ctx, facts) || manages;
      return participant && !isItEmployeeTaskClosed(task.status);
    }
    if (manages) return true;
    if (isWithdrawing(ctx, entityId)) return true;
    return pendingRemovalBy(ctx, task);
  },
};

/** Withdraw a stored file its `$push` never linked — best effort, as vehicle checks do. */
const withdraw = async (ctx: AuthContext, taskId: string, fileId: string): Promise<void> => {
  await withdrawing
    .run({ taskId, userId: ctx.userId }, () => fileService.softDelete(ctx, fileId))
    .catch(() => undefined);
};

const commentKey = (commentId: unknown): string =>
  commentId === null ? 'post' : String(commentId);

/** Images ever added to the post (`commentId` null) or to one comment — removed ones included. */
const imagesOn = (task: ItEmployeeTaskDoc, commentId: string | null): number =>
  task.images.filter((image) => commentKey(image.commentId) === (commentId ?? 'post')).length;

const notFound = (): NotFoundError => new NotFoundError('employee task not found');

/** An image added — or found, for a repeated `clientFileId` (`created: false`). */
export interface ItEmployeeTaskImageAdded {
  task: ItEmployeeTaskDoc;
  created: boolean;
}

/**
 * Add one image to the post or to a comment (design §7.1, §7.3). Refusals before any byte is
 * stored, in order: the task (404), the comment — one of this task's (404) — the uploader (403),
 * then a repeated `clientFileId` answers with what is there (200), then the task open, the
 * 30-minute window and the cap (422). The file category refuses a wrong type or size (422).
 */
export const addItEmployeeTaskImage = async (
  ctx: AuthContext,
  taskId: string,
  fields: ItEmployeeTaskImageFields,
  binary: UploadedBinary,
): Promise<ItEmployeeTaskImageAdded> => {
  const now = new Date();
  const task = await itEmployeeTaskRepository.findReadable(taskId, ctx);
  if (task === null) throw notFound();
  const commentId = fields.commentId ?? null;
  let ownerId: string | null;
  let madeAt: Date;
  if (commentId === null) {
    ownerId = task.createdBy === null ? null : String(task.createdBy);
    madeAt = task.createdAt;
  } else {
    const comment = await itEmployeeTaskEventRepository.findComment(taskId, commentId);
    if (comment === null) throw new NotFoundError('this comment is not one of this task’s');
    ownerId = comment.actorUserId === null ? null : String(comment.actorUserId);
    madeAt = comment.at;
  }
  assertUploader({ ownerId, callerId: ctx.userId, commentId });
  if (task.images.some((image) => image.clientFileId === fields.clientFileId)) {
    return { task, created: false };
  }
  const settle = (current: ItEmployeeTaskDoc): void =>
    assertImageRoom({
      task: current,
      madeAt,
      count: imagesOn(current, commentId),
      commentId,
      now,
    });
  settle(task);

  // The bytes, through the Files service (its category refuses a wrong type or size). The display
  // name carries no extension: the platform appends the stored one on download.
  const file = await fileService.upload(
    ctx,
    {
      moduleId: 'it',
      entityType: 'employeeTask',
      entityId: taskId,
      categoryId: await employeeTaskImageCategory(),
      displayName: `${task.code}-${String(task.images.length + 1)}`,
      visibility: 'private',
      tags: [],
    },
    binary,
  );

  const image: ItEmployeeTaskImageSub = {
    fileId: file._id,
    commentId: commentId === null ? null : new Types.ObjectId(commentId),
    fileName: file.originalName,
    mime: file.mime,
    size: file.size,
    uploadedBy: new Types.ObjectId(ctx.userId),
    uploadedAt: new Date(),
    clientFileId: fields.clientFileId,
    removedAt: null,
    removedBy: null,
  };
  const linked = await itEmployeeTaskRepository.pushImage(taskId, image, imageCapOf(commentId));
  if (linked !== null) return { task: linked, created: true };

  // A racing upload, a repeat or a close got there first: the stored file is an orphan, withdrawn,
  // and the caller is told what the task now says.
  await withdraw(ctx, taskId, String(file._id));
  const current = await itEmployeeTaskRepository.findReadable(taskId, ctx);
  if (current === null) throw notFound();
  if (current.images.some((entry) => entry.clientFileId === fields.clientFileId)) {
    return { task: current, created: false };
  }
  settle(current);
  // Unreachable while the rules above and the `$push`'s filter agree; never a silent success.
  throw new StaleDocumentError();
};

/**
 * One image's bytes (design §7.3): the task under the read rule, then the file only when it is one
 * of THIS task's live images — another task's file id, or a removed image, is a 404 — then the
 * Files service, whose authorizer asks the read rule again.
 */
export const readItEmployeeTaskImage = async (
  ctx: AuthContext,
  taskId: string,
  fileId: string,
): Promise<{ buffer: Buffer; mime: string; fileName: string }> => {
  const task = await itEmployeeTaskRepository.findReadable(taskId, ctx);
  if (task === null) throw notFound();
  const image = task.images.find((entry) => String(entry.fileId) === fileId);
  if (image === undefined || image.removedAt !== null) {
    throw new NotFoundError('this image is not on this task');
  }
  const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, fileId);
  return { buffer, mime: doc.mime, fileName: doc.originalName };
};

/**
 * Remove an image posted by mistake (design §1.3 item 15): its poster or a manager while the task is
 * open, a manager after it closes. The image is marked removed (a conditional update that leaves the
 * version alone) and an `imageRemoved` row appended, together; then the file is soft-deleted, which
 * the authorizer allows for a manager or for this pending removal by its poster. Its place then
 * reads «أُزيلت الصورة».
 */
export const removeItEmployeeTaskImage = async (
  ctx: AuthContext,
  taskId: string,
  fileId: string,
): Promise<ItEmployeeTaskDoc> => {
  const task = await itEmployeeTaskRepository.findReadable(taskId, ctx);
  if (task === null) throw notFound();
  const image = task.images.find((entry) => String(entry.fileId) === fileId);
  if (image === undefined || image.removedAt !== null) {
    throw new NotFoundError('this image is not on this task');
  }
  const manages = managesTask(ctx, managedFacts(task));
  assertMayRemoveImage({
    task,
    uploadedBy: String(image.uploadedBy),
    callerId: ctx.userId,
    manages,
  });

  const at = new Date();
  await itEmployeeTaskEventRepository.ensureCollection();
  const removed = await unitOfWork(async (session) => {
    const marked = await itEmployeeTaskRepository.markImageRemoved(taskId, fileId, ctx.userId, at, {
      // A poster's removal must still find the task open at the moment of the write.
      openOnly: !manages,
      session,
    });
    if (marked === null) return null;
    await itEmployeeTaskEventRepository.append(
      {
        subjectId: new Types.ObjectId(taskId),
        type: 'imageRemoved',
        at,
        actorUserId: new Types.ObjectId(ctx.userId),
        actorName: actorNamesOf(ctx)[ctx.locale === 'ar' ? 'ar' : 'en'],
        actorNames: actorNamesOf(ctx),
        fileId: new Types.ObjectId(fileId),
        metadata: {},
        notes: null,
      },
      { by: ctx.userId, session },
    );
    return marked;
  });
  if (removed === null) {
    // Someone removed it first, or the task closed under a poster's removal.
    const current = await itEmployeeTaskRepository.findReadable(taskId, ctx);
    if (current === null) throw notFound();
    const now = current.images.find((entry) => String(entry.fileId) === fileId);
    if (now === undefined || now.removedAt !== null) {
      throw new NotFoundError('this image is not on this task');
    }
    assertMayRemoveImage({
      task: current,
      uploadedBy: String(now.uploadedBy),
      callerId: ctx.userId,
      manages: managesTask(ctx, managedFacts(current)),
    });
    throw new StaleDocumentError();
  }
  // The removal is recorded and no IT read serves the image any more; a file the Files service
  // could not delete is a line in the log, not an error for the reader.
  await fileService.softDelete(ctx, fileId).catch((err: unknown) => {
    logger.warn({ err, taskId, fileId }, 'employee tasks: a removed image’s file was not deleted');
  });
  return removed;
};
