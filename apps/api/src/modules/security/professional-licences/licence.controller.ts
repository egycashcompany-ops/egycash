// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type ListSecurityProfessionalLicencesQuery,
  type MoveSecurityProfessionalLicence,
  type OpenSecurityProfessionalLicence,
  type UpdateSecurityProfessionalLicence,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, ok, validated } from '../../../platform/web';
import { securityProfessionalLicenceService } from './licence.service';

type IdParam = { id: string };
type EmployeeIdParam = { employeeId: string };

export const listProfessionalLicences = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityProfessionalLicencesQuery>(req);
  const page = await securityProfessionalLicenceService.list(query, authContext(req));
  ok(res, page.items, page.meta);
};

export const listEmployeeProfessionalLicences = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, EmployeeIdParam>(req);
  ok(
    res,
    await securityProfessionalLicenceService.listByEmployee(params.employeeId, authContext(req)),
  );
};

export const getProfessionalLicence = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await securityProfessionalLicenceService.get(params.id, authContext(req)));
};

export const openProfessionalLicence = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OpenSecurityProfessionalLicence>(req);
  const doc = await securityProfessionalLicenceService.open(body, authContext(req));
  created(res, await securityProfessionalLicenceService.get(String(doc._id), authContext(req)));
};

export const updateProfessionalLicence = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateSecurityProfessionalLicence, never, IdParam>(req);
  await securityProfessionalLicenceService.update(params.id, body, authContext(req));
  ok(res, await securityProfessionalLicenceService.get(params.id, authContext(req)));
};

export const moveProfessionalLicence = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<MoveSecurityProfessionalLicence, never, IdParam>(req);
  await securityProfessionalLicenceService.move(params.id, body, authContext(req));
  ok(res, await securityProfessionalLicenceService.get(params.id, authContext(req)));
};
