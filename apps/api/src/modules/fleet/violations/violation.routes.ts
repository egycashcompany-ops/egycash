import { Router } from 'express';
import { z } from 'zod';
import {
  FLEET_VIOLATION_READ_KEYS,
  FleetViolationRollupQuerySchema,
  ListFleetViolationsQuerySchema,
  NameFleetViolationDriverSchema,
  RecordFleetDriverViolationSchema,
  RecordFleetDriverViolationsSchema,
  RecordFleetVehicleViolationSchema,
  SetFleetGrievanceSchema,
  SetFleetViolationCollectedSchema,
  MoveFleetViolationsSchema,
  SetRollupCollectedSchema,
  UpdateFleetViolationSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize, authorizeAny } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { fleetOrgWideOnly } from '../fleet-reach';
import {
  deleteViolation,
  getViolationRollup,
  listViolations,
  nameViolationDriver,
  recordDriverViolation,
  recordDriverViolations,
  recordVehicleViolation,
  setGrievance,
  moveViolations,
  setRollupCollected,
  setViolationCollected,
  updateViolation,
  violationDriverChoices,
} from './violation.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

// «ميقدرش يعمل اى اكشن غير انه يغير اسمه السواق» (owner, 2026-12-14 and 2026-12-21, R4). The list
// answers every reader of the ledger and every namer: an organization-wide reader sees it all, any
// other reader only the «مجهول» drivers' fines on his cars and the ones he named (the controller).
// The statement board and every write on the ledger are company-wide: `fleetOrgWideOnly` after the
// route's own `authorize`, on the same key. A branch user's one act is naming a driver (`/:id/driver`).
export const buildFleetViolationsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorizeAny(...FLEET_VIOLATION_READ_KEYS),
    validate({ query: ListFleetViolationsQuerySchema }),
    asyncHandler(listViolations),
  );
  // §2.9 — the annual per-(vehicle, year) rollup, derived at query time.
  router.get(
    '/rollup',
    authenticate,
    authorize('fleetViolation.view'),
    fleetOrgWideOnly('fleetViolation.view'),
    validate({ query: FleetViolationRollupQuerySchema }),
    asyncHandler(getViolationRollup),
  );
  router.post(
    '/vehicle',
    authenticate,
    authorize('fleetViolation.record'),
    fleetOrgWideOnly('fleetViolation.record'),
    validate({ body: RecordFleetVehicleViolationSchema }),
    asyncHandler(recordVehicleViolation),
  );
  router.post(
    '/driver',
    authenticate,
    authorize('fleetViolation.record'),
    fleetOrgWideOnly('fleetViolation.record'),
    validate({ body: RecordFleetDriverViolationSchema }),
    asyncHandler(recordDriverViolation),
  );
  // The drivers' bar files a vehicle's fines in one act — all of them, or none (see the service).
  router.post(
    '/driver/batch',
    authenticate,
    authorize('fleetViolation.record'),
    fleetOrgWideOnly('fleetViolation.record'),
    validate({ body: RecordFleetDriverViolationsSchema }),
    asyncHandler(recordDriverViolations),
  );
  // Carrying driver fines onto a car's statement — a correction of where a fine is COUNTED, so it
  // is the edit grant rather than the collect one. Declared before `/:id/…`, as the tick is, or
  // «move» would be read as an id.
  router.patch(
    '/move',
    authenticate,
    authorize('fleetViolation.edit'),
    fleetOrgWideOnly('fleetViolation.edit'),
    validate({ body: MoveFleetViolationsSchema }),
    asyncHandler(moveViolations),
  );
  // The GROUP tick: one (vehicle, year) settled in one act. Declared BEFORE `/:id/collected`, or
  // «collected» would be read as an id and rejected as a malformed ObjectId.
  router.patch(
    '/collected',
    authenticate,
    authorize('fleetViolation.collect'),
    fleetOrgWideOnly('fleetViolation.collect'),
    validate({ body: SetRollupCollectedSchema }),
    asyncHandler(setRollupCollected),
  );
  // Collecting is its own grant: the cashier who ticks a row is not the clerk who corrects it.
  router.patch(
    '/:id/collected',
    authenticate,
    authorize('fleetViolation.collect'),
    fleetOrgWideOnly('fleetViolation.collect'),
    validate({ body: SetFleetViolationCollectedSchema, params: IdParamSchema }),
    asyncHandler(setViolationCollected),
  );
  // «حدد السائق» — a branch user names the driver of an «مجهول» fine on his branch's car, once
  // (owner, 2026-12-14, B3). Not company-wide: it is the branch's own question. The choices are the
  // drivers of that car's branch; both answer 404 outside the nameDriver key's reach.
  router.get(
    '/:id/driver-choices',
    authenticate,
    authorize('fleetViolation.nameDriver'),
    validate({ params: IdParamSchema }),
    asyncHandler(violationDriverChoices),
  );
  router.patch(
    '/:id/driver',
    authenticate,
    authorize('fleetViolation.nameDriver'),
    validate({ body: NameFleetViolationDriverSchema, params: IdParamSchema }),
    asyncHandler(nameViolationDriver),
  );
  // H9's fate — the ONE per-(vehicle, year) figure; PUT because it is a set/replace.
  router.put(
    '/grievance',
    authenticate,
    authorize('fleetViolation.grievance'),
    fleetOrgWideOnly('fleetViolation.grievance'),
    validate({ body: SetFleetGrievanceSchema }),
    asyncHandler(setGrievance),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('fleetViolation.edit'),
    fleetOrgWideOnly('fleetViolation.edit'),
    validate({ body: UpdateFleetViolationSchema, params: IdParamSchema }),
    asyncHandler(updateViolation),
  );
  router.delete(
    '/:id',
    authenticate,
    authorize('fleetViolation.delete'),
    fleetOrgWideOnly('fleetViolation.delete'),
    validate({ params: IdParamSchema }),
    asyncHandler(deleteViolation),
  );
  return router;
};
