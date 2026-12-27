// Thin HTTP mapping only (ADR-003): the refused phone punches («محاولات الحضور المرفوضة»).
import { type Request, type Response } from 'express';
import {
  type ListRefusedPunchAttemptsQuery,
  type RefusedAttemptsByAreaQuery,
} from '@ecms/contracts';
import { ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { scopeSelector } from '../../../../shared/types';
import { punchAttemptService } from './punch-attempt.service';

/** Reach follows the PERSON, as on the punches: the employee's branch. */
export const listRefusedPunchAttempts = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListRefusedPunchAttemptsQuery, never>(req);
  const page = await punchAttemptService.list(
    ctx,
    query,
    scopeSelector(ctx, 'attendanceAttempt.view'),
  );
  ok(res, page.items, page.meta);
};

export const refusedPunchAttemptsByArea = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, RefusedAttemptsByAreaQuery, never>(req);
  ok(res, await punchAttemptService.byArea(query, scopeSelector(ctx, 'attendanceAttempt.view')));
};
