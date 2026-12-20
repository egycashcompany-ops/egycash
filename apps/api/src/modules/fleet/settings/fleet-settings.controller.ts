// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type SetFleetSetting } from '@ecms/contracts';
import { noContent, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { fleetSettingsService } from './fleet-settings.service';

export const setFleetSetting = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SetFleetSetting>(req);
  await fleetSettingsService.set(authContext(req), body);
  noContent(res);
};
