// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type PreviewReportingLine, type SetReportingLine } from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { reportingLinesService } from './reporting-lines.service';

/** One box's line — answers with the fresh chart, which the page puts straight into its cache. */
export const setReportingLine = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<SetReportingLine, never, { placeId: string }>(req);
  ok(res, await reportingLinesService.set(authContext(req), params.placeId, body));
};

export const previewReportingLine = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<PreviewReportingLine>(req);
  ok(res, await reportingLinesService.preview(authContext(req), body));
};

export const getReportingState = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await reportingLinesService.state());
};
