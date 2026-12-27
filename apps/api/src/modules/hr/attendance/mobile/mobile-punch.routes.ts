// /hr/attendance/mobile — the employee's own phone check-in (D13).
//
// authenticate → rate limit → validate → controller. NO `authorize`, and that is the design: every
// route is about the caller's own employee record, resolved from the token in the service, so
// there is no other person a request could name and no permission to check (the same «own by
// construction» as the other self-service reads). Every limit counts per account.
//
// Mounted before any attendance router with a `/:id` route could read `mobile` as an id.
import { type Request, Router } from 'express';
import { z } from 'zod';
import {
  ConfirmMobileDeviceSchema,
  MobilePunchOptionsSchema,
  MobilePunchPlaceQuerySchema,
  MobilePunchSchema,
  RegisterMobileDeviceSchema,
  ReportClientPunchRefusalSchema,
} from '@ecms/contracts';
import { authenticate, authContextOrNull } from '../../../../platform/auth';
import { asyncHandler, validate } from '../../../../platform/web';
import { rateLimit } from '../../../../infrastructure/redis/rate-limiter';
import {
  confirmMobileDevice,
  getMyMobileAttendance,
  mobileDeviceConfirmOptions,
  mobileDeviceOptions,
  mobilePunch,
  mobilePunchOptions,
  mobilePunchPlace,
  registerMobileDevice,
  reportClientPunchRefusal,
} from './mobile-punch.controller';

const perUser = (req: Request): string | null => authContextOrNull(req)?.userId ?? null;

/** A challenge about the phone itself takes no input: the person and the session are the token's. */
const NoBodySchema = z.object({}).strict();

/**
 * The limits, per account. The card reads the day on focus and asks for a punch challenge ahead of
 * the tap; a person punches twice a day. A refused punch is kept, so the punch limit is also what
 * bounds how much one account can write into the review list.
 */
const LIMITS = {
  me: { name: 'attendance-mobile-me', windowSeconds: 60, max: 60 },
  deviceOptions: { name: 'attendance-mobile-device-options', windowSeconds: 300, max: 10 },
  device: { name: 'attendance-mobile-device', windowSeconds: 300, max: 10 },
  // Asked for ahead of the tap, as a punch's is.
  confirmOptions: { name: 'attendance-mobile-confirm-options', windowSeconds: 60, max: 20 },
  confirm: { name: 'attendance-mobile-confirm', windowSeconds: 300, max: 10 },
  punchOptions: { name: 'attendance-mobile-punch-options', windowSeconds: 60, max: 20 },
  // Asked while the person walks in, once every few seconds at most (`PLACE_ASK_GAP_MS`). It is also
  // what bounds how much of the company's map one account could draw by asking about made-up points.
  place: { name: 'attendance-mobile-place', windowSeconds: 60, max: 20 },
  punch: { name: 'attendance-mobile-punch', windowSeconds: 300, max: 20 },
  attempts: { name: 'attendance-mobile-attempts', windowSeconds: 60, max: 20 },
} as const;

const limit = (rule: (typeof LIMITS)[keyof typeof LIMITS]) =>
  rateLimit({ ...rule, keyOf: perUser });

export const buildAttendanceMobileRouter = (): Router => {
  const router = Router();

  router.get('/me', authenticate, limit(LIMITS.me), asyncHandler(getMyMobileAttendance));
  router.post(
    '/me/device/options',
    authenticate,
    limit(LIMITS.deviceOptions),
    validate({ body: NoBodySchema }),
    asyncHandler(mobileDeviceOptions),
  );
  router.post(
    '/me/device',
    authenticate,
    limit(LIMITS.device),
    validate({ body: RegisterMobileDeviceSchema }),
    asyncHandler(registerMobileDevice),
  );
  router.post(
    '/me/device/confirm/options',
    authenticate,
    limit(LIMITS.confirmOptions),
    validate({ body: NoBodySchema }),
    asyncHandler(mobileDeviceConfirmOptions),
  );
  router.post(
    '/me/device/confirm',
    authenticate,
    limit(LIMITS.confirm),
    validate({ body: ConfirmMobileDeviceSchema }),
    asyncHandler(confirmMobileDevice),
  );
  router.post(
    '/me/punch/options',
    authenticate,
    limit(LIMITS.punchOptions),
    validate({ body: MobilePunchOptionsSchema }),
    asyncHandler(mobilePunchOptions),
  );
  // A POST that writes nothing: a position does not belong in an address, which every log keeps.
  router.post(
    '/me/place',
    authenticate,
    limit(LIMITS.place),
    validate({ body: MobilePunchPlaceQuerySchema }),
    asyncHandler(mobilePunchPlace),
  );
  router.post(
    '/me/punch',
    authenticate,
    limit(LIMITS.punch),
    validate({ body: MobilePunchSchema }),
    asyncHandler(mobilePunch),
  );
  router.post(
    '/me/attempts',
    authenticate,
    limit(LIMITS.attempts),
    validate({ body: ReportClientPunchRefusalSchema }),
    asyncHandler(reportClientPunchRefusal),
  );

  return router;
};
