import { type Request, type Response } from 'express';
import { type CreateJobTitle, type UpdateJobTitle } from '@ecms/contracts';
import { type ListJobTitlesQuery } from './job-title.validation';
import { created, noContent, ok } from '../../../infrastructure/http/respond';
import { validated } from '../../../infrastructure/http/validate';
import { scopeSelector } from '../../../shared/types';
import { authContext } from '../../auth';
import { jobTitleService } from './job-title.service';

type IdParam = { id: string };

export const listJobTitles = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListJobTitlesQuery>(req);
  const page = await jobTitleService.list(query, scopeSelector(ctx, 'jobTitle.view'));
  // `okPage` takes a SYNC mapper and naming the shifts is a query, so the page is mapped here and
  // handed to `ok` with its own meta — one seam call for the page, not one per row.
  ok(res, await jobTitleService.toDtos(page.items), page.meta);
};

export const getJobTitle = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await jobTitleService.toDtoNamed(await jobTitleService.getById(params.id)));
};

/**
 * The dropdown surface (see the service for why it is not gated by `jobTitle.view`).
 *
 * Authenticated only — it is the same decoupling `org-unit.http.ts` states for the other three
 * units, and stating it differently here would be the two-answers-to-one-question failure.
 */
export const jobTitleOptions = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await jobTitleService.placedOptions());
};

export const createJobTitle = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<CreateJobTitle>(req);
  const doc = await jobTitleService.create(body, ctx.userId);
  created(res, await jobTitleService.toDtoNamed(doc), `/api/v1/platform/job-titles/${String(doc._id)}`);
};

export const updateJobTitle = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateJobTitle, never, IdParam>(req);
  ok(res, await jobTitleService.toDtoNamed(await jobTitleService.update(params.id, body, ctx.userId)));
};

export const deleteJobTitle = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await jobTitleService.softDelete(params.id, ctx.userId);
  noContent(res);
};
