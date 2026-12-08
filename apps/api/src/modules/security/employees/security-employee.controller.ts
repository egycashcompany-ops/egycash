// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type ListSecurityEmployeesQuery } from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { hasPermission, scopeSelector } from '../../../shared/types';
import { securityEmployeeService } from './security-employee.service';

/** The read grant the register is scoped by. */
const READ = 'securityEmployee.view';

/**
 * Whether this caller sees the national ID in full. Read once, here, and handed down — the
 * service never asks the request anything, and the grant is the only thing that unmasks.
 */
const unmasked = (req: Request): boolean =>
  hasPermission(authContext(req), 'securityEmployee.viewSensitive');

export const listSecurityEmployees = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityEmployeesQuery>(req);
  const page = await securityEmployeeService.list(
    query,
    scopeSelector(authContext(req), READ),
    unmasked(req),
  );
  ok(res, page.items, page.meta);
};

/** What the filter bar may offer — the values the people in the reader's scope actually hold. */
export const getSecurityEmployeeFilterOptions = async (
  req: Request,
  res: Response,
): Promise<void> => {
  ok(res, await securityEmployeeService.filterOptions(scopeSelector(authContext(req), READ)));
};

export const getSecurityEmployee = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { employeeId: string }>(req);
  ok(
    res,
    await securityEmployeeService.get(
      params.employeeId,
      scopeSelector(authContext(req), READ),
      unmasked(req),
    ),
  );
};
