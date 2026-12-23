// /atm/crew-board — «لوحة تشغيلة الصراف الآلي» (docs/12-planning/atm-crew-board.md §8.9).
//
// authenticate → gate → (rate limit) → validate. Reading the board and its branches rides
// `atmCrew.view`; planning it rides `atmCrew.plan` — one grant for placing, moving and clearing, as
// on the CIT board. Which branch either reaches is decided in the service from the caller's grants
// (crew-branch.ts), never from the body. `/context` and `/standing` — the standing crew as one day
// allows it, for «تحميل الطاقم الثابت» (a read, §24.2) — are declared before `/`. `PUT /release` sets
// the branch's «وقت نزول التشغيلة» (§25): the plan's own key, for whoever plans the board says when it
// goes out.
import { type Request, Router } from 'express';
import {
  AtmCrewBoardQuerySchema,
  AtmCrewStandingQuerySchema,
  SaveAtmCrewPlanSchema,
  SetAtmCrewReleaseSchema,
} from '@ecms/contracts';
import { authenticate, authContextOrNull } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { rateLimit } from '../../../infrastructure/redis/rate-limiter';
import {
  getAtmCrewBoard,
  getAtmCrewContext,
  getAtmCrewStanding,
  planAtmCrew,
  setAtmCrewRelease,
} from './crew.controller';

const perUser = (req: Request): string | null => authContextOrNull(req)?.userId ?? null;

export const buildAtmCrewRouter = (): Router => {
  const router = Router();
  router.get('/context', authenticate, authorize('atmCrew.view'), asyncHandler(getAtmCrewContext));
  router.get(
    '/standing',
    authenticate,
    authorize('atmCrew.view'),
    validate({ query: AtmCrewStandingQuerySchema }),
    asyncHandler(getAtmCrewStanding),
  );
  router.get(
    '/',
    authenticate,
    authorize('atmCrew.view'),
    validate({ query: AtmCrewBoardQuerySchema }),
    asyncHandler(getAtmCrewBoard),
  );
  // The zone save's limit (map.routes.ts): a desk saves a day a few times a minute at most.
  router.post(
    '/',
    authenticate,
    authorize('atmCrew.plan'),
    rateLimit({ name: 'atm-crew-board-save', windowSeconds: 60, max: 30, keyOf: perUser }),
    validate({ body: SaveAtmCrewPlanSchema }),
    asyncHandler(planAtmCrew),
  );
  router.put(
    '/release',
    authenticate,
    authorize('atmCrew.plan'),
    rateLimit({ name: 'atm-crew-board-release', windowSeconds: 60, max: 30, keyOf: perUser }),
    validate({ body: SetAtmCrewReleaseSchema }),
    asyncHandler(setAtmCrewRelease),
  );
  return router;
};
