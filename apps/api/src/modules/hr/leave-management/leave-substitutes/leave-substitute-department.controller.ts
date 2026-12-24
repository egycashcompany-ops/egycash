// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type UpdateLeaveSubstituteDepartment } from '@ecms/contracts';
import { ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { leaveSubstituteDepartmentService } from './leave-substitute-department.service';

type DepartmentParam = { departmentCatalogId: string };

export const listLeaveSubstituteDepartments = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  ok(res, await leaveSubstituteDepartmentService.list());
};

export const updateLeaveSubstituteDepartment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateLeaveSubstituteDepartment, never, DepartmentParam>(req);
  ok(res, await leaveSubstituteDepartmentService.update(ctx, params.departmentCatalogId, body));
};
