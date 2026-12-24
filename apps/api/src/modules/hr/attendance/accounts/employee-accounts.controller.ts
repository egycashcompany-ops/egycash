// Thin HTTP mapping only (ADR-003): «الحسابات والبصمة».
import { type Request, type Response } from 'express';
import { type ListEmployeeAccountsQuery } from '@ecms/contracts';
import { ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { scopeSelector } from '../../../../shared/types';
import { employeeAccountsService } from './employee-accounts.service';

/** Reach follows the PERSON: a branch reader sees the accounts of the employees of their branch. */
export const listEmployeeAccounts = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListEmployeeAccountsQuery, never>(req);
  ok(res, await employeeAccountsService.list(query, scopeSelector(ctx, 'attendanceAccount.view')));
};
