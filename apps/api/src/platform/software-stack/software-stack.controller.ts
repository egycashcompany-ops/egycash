import { type Request, type Response } from 'express';
import { ok } from '../../infrastructure/http/respond';
import { authContext } from '../auth';
import { softwareStackService } from './software-stack.service';

/**
 * The list names every package and version the system runs, and the advisories against them: no
 * browser cache or proxy keeps a copy.
 */
const noStore = (res: Response): void => {
  res.set('Cache-Control', 'no-store');
};

export const getSoftwareStack = async (req: Request, res: Response): Promise<void> => {
  noStore(res);
  ok(res, await softwareStackService.getOverview(authContext(req)));
};

export const requestSoftwareStackCheck = async (req: Request, res: Response): Promise<void> => {
  noStore(res);
  ok(res, await softwareStackService.requestCheck(authContext(req)));
};
