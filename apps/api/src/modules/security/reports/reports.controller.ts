// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type SecurityReportsQuery } from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { securityReportsService } from './reports.service';

export const getSecurityReports = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, SecurityReportsQuery>(req);
  ok(res, await securityReportsService.forPeriod(authContext(req), query));
};
