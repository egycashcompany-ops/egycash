// /atm/standing-crew — «الطاقم الثابت للصراف الآلي» (docs/12-planning/atm-crew-board.md §22.7.1,
// SC-5).
//
// authenticate → gate → (rate limit) → validate. The board's grants exactly: reading rides
// `atmCrew.view`, saving `atmCrew.plan` — a standing crew is the board's surface, not a new delegable
// decision (Fleet's own precedent, fleet/fixed-roster/fixed-roster.routes.ts). Which branch either
// reaches is decided in the service from the caller's grants (crew/crew-branch.ts), never from the
// body.
import { type Request, Router } from 'express';
import { AtmStandingCrewQuerySchema, SaveAtmStandingCrewSchema } from '@ecms/contracts';
import { authenticate, authContextOrNull } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { rateLimit } from '../../../infrastructure/redis/rate-limiter';
import { getAtmStandingCrew, saveAtmStandingCrew } from './standing-crew.controller';

const perUser = (req: Request): string | null => authContextOrNull(req)?.userId ?? null;

export const buildAtmStandingCrewRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('atmCrew.view'),
    validate({ query: AtmStandingCrewQuerySchema }),
    asyncHandler(getAtmStandingCrew),
  );
  // The board save's limit (crew.routes.ts): a desk saves the page a few times a minute at most.
  router.post(
    '/',
    authenticate,
    authorize('atmCrew.plan'),
    rateLimit({ name: 'atm-standing-crew-save', windowSeconds: 60, max: 30, keyOf: perUser }),
    validate({ body: SaveAtmStandingCrewSchema }),
    asyncHandler(saveAtmStandingCrew),
  );
  return router;
};
