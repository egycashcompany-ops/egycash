// The procurement policy's calls (ADR-013; P3 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/procurement/procurement-policy/procurement-policy.routes.ts`
// serves. There is one policy, so no id. The bands' save answers the whole policy as it now stands;
// the signatories' answers nothing (204): they are platform settings with no version, saved one by
// one, so what they now are is read, never taken from the answer.
import {
  type AdministrationProcurementPolicyDto,
  type UpdateAdministrationProcurementPolicy,
  type UpdateAdministrationSignatories,
} from '@ecms/contracts';
import { get, patch } from '../../../shared/lib/api-client';

export const getProcurementPolicy = (): Promise<AdministrationProcurementPolicyDto> =>
  get<AdministrationProcurementPolicyDto>('/administration/procurement-policy');

export const updateProcurementPolicy = (
  body: UpdateAdministrationProcurementPolicy,
): Promise<AdministrationProcurementPolicyDto> =>
  patch<AdministrationProcurementPolicyDto>('/administration/procurement-policy', body);

export const updateSignatories = (body: UpdateAdministrationSignatories): Promise<void> =>
  patch<void>('/administration/procurement-policy/signatories', body);
