// Thin HTTP mapping only (ADR-003): HR's registered phones («موبايلات الحضور»).
import { type Request, type Response } from 'express';
import { type ListMobileDevicesQuery, type RevokeMobileDevice } from '@ecms/contracts';
import { ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { scopeSelector } from '../../../../shared/types';
import { mobileDeviceService } from './mobile-device.service';

type IdParam = { id: string };

/**
 * Reach follows the PERSON: the repository scopes on the employee's branch, so a branch reader
 * lists — and removes — the phones of the people they reach, and no others.
 */
export const listMobileDevices = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListMobileDevicesQuery, never>(req);
  const page = await mobileDeviceService.list(
    ctx,
    query,
    scopeSelector(ctx, 'attendanceMobileDevice.view'),
  );
  ok(res, page.items, page.meta);
};

export const revokeMobileDevice = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<RevokeMobileDevice, never, IdParam>(req);
  ok(
    res,
    await mobileDeviceService.revoke(
      ctx,
      params.id,
      body,
      scopeSelector(ctx, 'attendanceMobileDevice.revoke'),
    ),
  );
};
