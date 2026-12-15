// /platform/software-stack — «البرمجيات والإصدارات» on /system/stack.
//
// `softwareStack.view` reads; `softwareStack.check` asks for a check now, limited per person —
// each one reaches three public registries, and the leases already keep it to one at a time.
// Both keys must be held company-wide (the service).
import { type Request, Router } from 'express';
import { RequestSoftwareStackCheckSchema } from '@ecms/contracts';
import { asyncHandler } from '../../infrastructure/http/async-handler';
import { validate } from '../../infrastructure/http/validate';
import { rateLimit } from '../../infrastructure/redis/rate-limiter';
import { authContextOrNull, authenticate } from '../auth';
import { authorize } from '../rbac';
import { getSoftwareStack, requestSoftwareStackCheck } from './software-stack.controller';

/** Checks per person per hour. */
export const SOFTWARE_STACK_CHECKS_PER_HOUR = 6;

const perUser = (req: Request): string | null => authContextOrNull(req)?.userId ?? null;

export const buildSoftwareStackRouter = (): Router => {
  const router = Router();
  router.get('/', authenticate, authorize('softwareStack.view'), asyncHandler(getSoftwareStack));
  router.post(
    '/checks',
    authenticate,
    authorize('softwareStack.check'),
    rateLimit({
      name: 'software-stack-check',
      windowSeconds: 3600,
      max: SOFTWARE_STACK_CHECKS_PER_HOUR,
      keyOf: perUser,
    }),
    validate({ body: RequestSoftwareStackCheckSchema }),
    asyncHandler(requestSoftwareStackCheck),
  );
  return router;
};
