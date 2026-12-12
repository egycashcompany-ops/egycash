// /atm/crew-job-titles — the /atm/settings card «طاقم الصراف الآلي — الوظائف»
// (crew-job-titles.service.ts; docs/12-planning/atm-crew-board.md §21, RT-2). `atmSettings.manage`,
// checked at organization scope in the service, as `/atm/leaders/departments` is.
import { Router, type Request, type Response } from 'express';
import { SaveAtmCrewJobTitlesSchema, type SaveAtmCrewJobTitles } from '@ecms/contracts';
import { authenticate, authContext } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, ok, validate, validated } from '../../../platform/web';
import { ATM_SETTINGS_KEY } from '../shared/settings-authority';
import { crewJobTitlesService } from './crew-job-titles.service';

const getTitles = async (req: Request, res: Response): Promise<void> => {
  ok(res, await crewJobTitlesService.get(authContext(req)));
};

const saveTitles = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SaveAtmCrewJobTitles>(req);
  ok(res, await crewJobTitlesService.save(body, authContext(req)));
};

export const buildAtmCrewJobTitlesRouter = (): Router => {
  const router = Router();
  router.get('/', authenticate, authorize(ATM_SETTINGS_KEY), asyncHandler(getTitles));
  router.put(
    '/',
    authenticate,
    authorize(ATM_SETTINGS_KEY),
    validate({ body: SaveAtmCrewJobTitlesSchema }),
    asyncHandler(saveTitles),
  );
  return router;
};
