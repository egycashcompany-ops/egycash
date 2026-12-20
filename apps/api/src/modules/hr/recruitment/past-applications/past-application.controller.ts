// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type ApplicationHistorySummaryQuery,
  type DecidePastApplication,
  type ListPastApplicationsQuery,
} from '@ecms/contracts';
import { ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { scopeSelector } from '../../../../shared/types';
import { ValidationError } from '../../../../shared/errors';
import { applicationHistoryService } from './application-history.service';
import {
  pastApplicationImportService,
  type PastSheetUpload,
} from './past-application-import.service';
import { toPastApplicationDto } from './past-application.mapper';
import { pastApplicationRepository } from './past-application.repository';

type IdParam = { id: string };

/** Multer reads a multipart file name as latin1; an Arabic one is turned back here. */
const uploadName = (raw: string): string => Buffer.from(raw, 'latin1').toString('utf8');

const uploadOf = (req: Request): PastSheetUpload => {
  const file = req.file;
  if (file === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'multipart field "file" is required' },
    ]);
  }
  return { fileName: uploadName(file.originalname), buffer: file.buffer };
};

export const listPastApplications = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListPastApplicationsQuery>(req);
  const scope = scopeSelector(authContext(req), 'applicant.view');
  okPage(res, await pastApplicationRepository.listPast(query, scope), toPastApplicationDto);
};

export const previewPastApplications = async (req: Request, res: Response): Promise<void> => {
  const scope = scopeSelector(authContext(req), 'applicant.view');
  ok(res, await pastApplicationImportService.preview(uploadOf(req), scope));
};

export const importPastApplications = async (req: Request, res: Response): Promise<void> => {
  ok(res, await pastApplicationImportService.apply(authContext(req), uploadOf(req)));
};

export const getApplicationHistory = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const scope = scopeSelector(authContext(req), 'applicant.view');
  ok(res, await applicationHistoryService.forApplicant(params.id, scope));
};

export const getApplicationHistorySummaries = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ApplicationHistorySummaryQuery>(req);
  const scope = scopeSelector(authContext(req), 'applicant.view');
  ok(res, await applicationHistoryService.summaries(query.applicantIds ?? [], scope));
};

export const decidePastApplication = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<DecidePastApplication, never, IdParam>(req);
  const scope = scopeSelector(ctx, 'applicant.edit');
  ok(res, await applicationHistoryService.decide(ctx, params.id, body, scope));
};
