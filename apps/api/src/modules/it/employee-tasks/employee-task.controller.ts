// Thin HTTP mapping only (ADR-003) for «مهمات الموظفين», plus the image's multipart intake — IT's
// single-file intake (`signedCopyUpload`), one file under the field `file`. Every write answers with
// the task in its new state (a comment, with its thread row), so a client never re-fetches to learn
// what its own action did.
import { type Request, type Response } from 'express';
import {
  type CancelItEmployeeTask,
  type ConfirmItEmployeeTask,
  type CreateItEmployeeTask,
  type CreateItEmployeeTaskComment,
  type ItEmployeeTaskImageFields,
  type ListItEmployeeTaskPeopleQuery,
  type ListItEmployeeTaskThreadQuery,
  type ListItEmployeeTasksQuery,
  type ReportItEmployeeTaskStep,
  type ReturnItEmployeeTask,
  type UpdateItEmployeeTask,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, ok, okPage, validated } from '../../../platform/web';
import { ValidationError } from '../../../shared/errors';
import {
  addItEmployeeTaskImage,
  readItEmployeeTaskImage,
  removeItEmployeeTaskImage,
} from './employee-task-images';
import { toItEmployeeTaskThreadEntryDto } from './employee-task.mappers';
import { itEmployeeTaskService } from './employee-task.service';

type IdParam = { id: string };
type FileParams = { id: string; fileId: string };

/** The board: `{ cards, counts, truncated }`. */
export const listItEmployeeTasks = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListItEmployeeTasksQuery>(req);
  ok(res, await itEmployeeTaskService.board(authContext(req), query));
};

/** The picker: active employee logins the caller's assign key reaches — names and codes only. */
export const listItEmployeeTaskPeople = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListItEmployeeTaskPeopleQuery>(req);
  const page = await itEmployeeTaskService.people(authContext(req), query);
  ok(res, page.items, page.meta);
};

export const getItEmployeeTask = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await itEmployeeTaskService.get(authContext(req), params.id));
};

/** The thread, oldest first. */
export const listItEmployeeTaskThread = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<never, ListItEmployeeTaskThreadQuery, IdParam>(req);
  const page = await itEmployeeTaskService.thread(authContext(req), params.id, query);
  okPage(res, page, toItEmployeeTaskThreadEntryDto);
};

/**
 * One image, shown in place. Cached for a year in the reader's browser only: a file id never
 * changes, and the task is read again on every poll, so a removed image is simply no longer asked
 * for.
 */
export const getItEmployeeTaskImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, FileParams>(req);
  const image = await readItEmployeeTaskImage(authContext(req), params.id, params.fileId);
  res.setHeader('Content-Type', image.mime);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(image.fileName)}"`);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(image.buffer);
};

/** «مهمة جديدة» — 201 for a new task, 200 for the one this creator's request id already made. */
export const createItEmployeeTask = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateItEmployeeTask>(req);
  const creation = await itEmployeeTaskService.create(authContext(req), body);
  if (creation.created) created(res, creation.task);
  else ok(res, creation.task);
};

export const updateItEmployeeTask = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateItEmployeeTask, never, IdParam>(req);
  ok(res, await itEmployeeTaskService.update(authContext(req), params.id, body));
};

export const reportItEmployeeTaskStep = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ReportItEmployeeTaskStep, never, IdParam>(req);
  ok(res, await itEmployeeTaskService.step(authContext(req), params.id, body));
};

export const confirmItEmployeeTask = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ConfirmItEmployeeTask, never, IdParam>(req);
  ok(res, await itEmployeeTaskService.confirm(authContext(req), params.id, body));
};

export const returnItEmployeeTask = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ReturnItEmployeeTask, never, IdParam>(req);
  ok(res, await itEmployeeTaskService.returnTask(authContext(req), params.id, body));
};

export const cancelItEmployeeTask = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CancelItEmployeeTask, never, IdParam>(req);
  ok(res, await itEmployeeTaskService.cancel(authContext(req), params.id, body));
};

/** A comment — 201, or 200 for the one this author's request id already posted. */
export const commentOnItEmployeeTask = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CreateItEmployeeTaskComment, never, IdParam>(req);
  const posted = await itEmployeeTaskService.comment(authContext(req), params.id, body);
  const dto = toItEmployeeTaskThreadEntryDto(posted.entry);
  if (posted.created) created(res, dto);
  else ok(res, dto);
};

/** One image onto the post or a comment — 201, or 200 for a `clientFileId` already there. */
export const addItEmployeeTaskImageHandler = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<ItEmployeeTaskImageFields, never, IdParam>(req);
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const ctx = authContext(req);
  const added = await addItEmployeeTaskImage(ctx, params.id, body, {
    originalName: uploaded.originalname,
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  });
  const dto = await itEmployeeTaskService.dto(ctx, added.task);
  if (added.created) created(res, dto);
  else ok(res, dto);
};

/** An image removed — its place then reads «أُزيلت الصورة». Answers with the task. */
export const removeItEmployeeTaskImageHandler = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, FileParams>(req);
  const ctx = authContext(req);
  const task = await removeItEmployeeTaskImage(ctx, params.id, params.fileId);
  ok(res, await itEmployeeTaskService.dto(ctx, task));
};
