// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type AnswerReturningReports,
  type ManagerReportsQuery,
  type PreviewReportingLine,
  type SetReportingLine,
  type SetReportingState,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { NotFoundError } from '../../../shared/errors';
import { hasPermission, scopeSelector } from '../../../shared/types';
import { placeAfter } from '../employee-management/employee-actions/manager-move';
import { employeeRepository } from '../employee-management/employees/employee.repository';
import { managerMovesService } from './manager-moves.service';
import { reportingLinesService } from './reporting-lines.service';
import { returningReportsService } from './returning-reports.service';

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

export const setReportingState = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SetReportingState>(req);
  ok(res, await reportingLinesService.setState(authContext(req), body.active));
};

export const clearPersonalLines = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { placeId: string }>(req);
  ok(res, await reportingLinesService.clearPersonal(authContext(req), params.placeId));
};

/** Whom a manager's move or exit concerns: read by whoever may record either, for an employee in reach. */
export const getManagerReports = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params, query } = validated<never, ManagerReportsQuery, { id: string }>(req);
  // Each key reaches its own employees: an exit may be recorded where a move may not.
  const inReach = await Promise.all(
    (['employee.manageActions', 'employee.exit'] as const)
      .filter((key) => hasPermission(ctx, key))
      .map((key) => employeeRepository.findById(params.id, scopeSelector(ctx, key))),
  );
  const employee = inReach.find((found) => found !== null);
  if (employee == null) throw new NotFoundError('employee not found');
  const { type, ...move } = query;
  const place = type === undefined ? null : placeAfter(employee, type, move);
  ok(res, await managerMovesService.reportsOf(params.id, place, ctx.userId));
};

/** Both ask it of an employee in the caller's reach, as the personnel actions do. */
const inReach = async (req: Request, id: string): Promise<void> => {
  const scope = scopeSelector(authContext(req), 'employee.manageActions');
  if ((await employeeRepository.findById(id, scope)) === null) {
    throw new NotFoundError('employee not found');
  }
};

export const getReturningReports = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { id: string }>(req);
  await inReach(req, params.id);
  ok(res, await returningReportsService.read(params.id));
};

export const answerReturningReports = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<AnswerReturningReports, never, { id: string }>(req);
  await inReach(req, params.id);
  ok(res, await returningReportsService.answer(authContext(req), params.id, body.back));
};
