// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type SaveSecurityLicenceRelatives } from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { hasPermission } from '../../../shared/types';
import { renderRelativesPaperHtml } from './relatives-paper';
import { securityLicenceRelativesService } from './relatives.service';

/**
 * Whether this reader sees the relatives' national IDs in full.
 *
 * Read once, here, and handed down — the service never asks the request anything, and this grant
 * is the only thing that unmasks. The same shape «بيانات الموظف الرئيسية» uses for the employee's
 * own number (§4.1 point 3).
 */
const unmasked = (req: Request): boolean =>
  hasPermission(authContext(req), 'licenceRelatives.viewSensitive');

export const getLicenceRelatives = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { employeeId: string }>(req);
  ok(
    res,
    await securityLicenceRelativesService.forEmployee(
      authContext(req),
      params.employeeId,
      unmasked(req),
    ),
  );
};

export const saveLicenceRelatives = async (req: Request, res: Response): Promise<void> => {
  const { body, params, query } = validated<
    SaveSecurityLicenceRelatives,
    { licenceId?: string },
    { employeeId: string }
  >(req);
  ok(
    res,
    await securityLicenceRelativesService.save(
      authContext(req),
      params.employeeId,
      body,
      query.licenceId ?? null,
    ),
  );
};

/**
 * The form as a printable page.
 *
 * `text/html`, fetched by the client and written into a window it opened itself — the same shape
 * the licence letters use, because an authenticated endpoint cannot be an `<a href>`.
 */
export const printLicenceRelatives = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { employeeId: string }>(req);
  const { applicant, form } = await securityLicenceRelativesService.forPrint(
    authContext(req),
    params.employeeId,
  );
  res.type('html').send(renderRelativesPaperHtml(applicant, form));
};
