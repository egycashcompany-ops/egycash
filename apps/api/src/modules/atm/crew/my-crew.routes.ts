// /atm/my-crew — «تشغيلتي» (docs/12-planning/atm-crew-board.md §25).
//
// authenticate → rate limit → controller. NO `authorize`, and that is the design (the phone
// check-in's, hr/attendance/mobile/mobile-punch.routes.ts): the answer is about the caller's own
// employee record, resolved from the token, so there is no other person a request could name. It
// takes no parameter at all.
import { type Request, Router } from 'express';
import { authenticate, authContextOrNull } from '../../../platform/auth';
import { asyncHandler } from '../../../platform/web';
import { rateLimit } from '../../../infrastructure/redis/rate-limiter';
import { getMyAtmCrew } from './crew.controller';

const perUser = (req: Request): string | null => authContextOrNull(req)?.userId ?? null;

export const buildMyAtmCrewRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    rateLimit({ name: 'atm-my-crew', windowSeconds: 60, max: 60, keyOf: perUser }),
    asyncHandler(getMyAtmCrew),
  );
  return router;
};
