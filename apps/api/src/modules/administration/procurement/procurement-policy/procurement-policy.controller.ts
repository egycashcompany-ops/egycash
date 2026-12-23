// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type UpdateAdministrationProcurementPolicy,
  type UpdateAdministrationSignatories,
} from '@ecms/contracts';
import { noContent, ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { toAdministrationProcurementPolicyDto } from '../../administration.mappers';
import { administrationProcurementPolicyService } from './procurement-policy.service';

export const getAdministrationProcurementPolicy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { policy, signatories } = await administrationProcurementPolicyService.get(
    authContext(req),
  );
  ok(res, toAdministrationProcurementPolicyDto(policy, signatories));
};

export const updateAdministrationProcurementPolicy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<UpdateAdministrationProcurementPolicy>(req);
  const { policy, signatories } = await administrationProcurementPolicyService.update(
    body,
    authContext(req),
  );
  ok(res, toAdministrationProcurementPolicyDto(policy, signatories));
};

export const updateAdministrationSignatories = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<UpdateAdministrationSignatories>(req);
  await administrationProcurementPolicyService.saveSignatories(body, authContext(req));
  noContent(res);
};
