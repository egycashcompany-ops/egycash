// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateSecurityWeaponLicense,
  type ListSecurityWeaponLicensesQuery,
  type UpdateSecurityWeaponLicense,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, noContent, ok } from '../../../platform/web';
import { validated } from '../../../platform/web';
import { securityWeaponLicenseService } from './weapon-license.service';

type IdParam = { id: string };
type EmployeeIdParam = { employeeId: string };

export const listWeaponLicenses = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityWeaponLicensesQuery>(req);
  const page = await securityWeaponLicenseService.list(query, authContext(req));
  ok(res, page.items, page.meta);
};

export const listEmployeeWeaponLicenses = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, EmployeeIdParam>(req);
  ok(res, await securityWeaponLicenseService.listByEmployee(params.employeeId, authContext(req)));
};

export const getWeaponLicense = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await securityWeaponLicenseService.get(params.id, authContext(req)));
};

export const createWeaponLicense = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateSecurityWeaponLicense>(req);
  created(res, await securityWeaponLicenseService.create(body, authContext(req)));
};

export const updateWeaponLicense = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateSecurityWeaponLicense, never, IdParam>(req);
  ok(res, await securityWeaponLicenseService.update(params.id, body, authContext(req)));
};

export const deleteWeaponLicense = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await securityWeaponLicenseService.remove(params.id, authContext(req));
  noContent(res);
};
