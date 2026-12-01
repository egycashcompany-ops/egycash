// `/security/visitor-visits` and `/security/equipment-movements` — the gate logs (SEC-5).
//
// Router: authenticate → authorize → validate → controller.
//
// FOUR KEYS PER SHEET, not one `manage`: the company may well let every guard on every gate WRITE
// the book while only a supervisor reads a year of it across branches, and «من بالداخل الآن» is a
// read that a gate needs and a report that an office wants. `view` / `create` / `edit` / `export`,
// as the weapon register has them.
//
// CLOSING IS AN `edit`, not a `create`. A visit is one row written twice (§5.4), and the guard who
// sees somebody out is changing the row that was opened — so the key that opens the gate book for
// writing is not the key that corrects what is in it.
import { Router } from 'express';
import {
  CloseSecurityEquipmentMovementSchema,
  CloseSecurityVisitorVisitSchema,
  ListSecurityEquipmentMovementsQuerySchema,
  ListSecurityVisitorVisitsQuerySchema,
  OpenSecurityEquipmentMovementSchema,
  OpenSecurityVisitorVisitSchema,
  SecurityGateLogIdParamSchema,
  UpdateSecurityVisitorVisitSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  closeEquipmentMovement,
  closeVisitorVisit,
  getEquipmentMovement,
  getVisitorVisit,
  listEquipmentMovements,
  listVisitorVisits,
  openEquipmentMovement,
  openVisitorVisit,
  updateVisitorVisit,
} from './gate-log.controller';

export const buildSecurityVisitorVisitsRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('visitorVisit.view'),
    validate({ query: ListSecurityVisitorVisitsQuerySchema }),
    asyncHandler(listVisitorVisits),
  );
  router.post(
    '/',
    authenticate,
    authorize('visitorVisit.create'),
    validate({ body: OpenSecurityVisitorVisitSchema }),
    asyncHandler(openVisitorVisit),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('visitorVisit.view'),
    validate({ params: SecurityGateLogIdParamSchema }),
    asyncHandler(getVisitorVisit),
  );
  router.post(
    '/:id/exit',
    authenticate,
    authorize('visitorVisit.edit'),
    validate({ params: SecurityGateLogIdParamSchema, body: CloseSecurityVisitorVisitSchema }),
    asyncHandler(closeVisitorVisit),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('visitorVisit.edit'),
    validate({ params: SecurityGateLogIdParamSchema, body: UpdateSecurityVisitorVisitSchema }),
    asyncHandler(updateVisitorVisit),
  );

  return router;
};

export const buildSecurityEquipmentMovementsRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('equipmentMovement.view'),
    validate({ query: ListSecurityEquipmentMovementsQuerySchema }),
    asyncHandler(listEquipmentMovements),
  );
  router.post(
    '/',
    authenticate,
    authorize('equipmentMovement.create'),
    validate({ body: OpenSecurityEquipmentMovementSchema }),
    asyncHandler(openEquipmentMovement),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('equipmentMovement.view'),
    validate({ params: SecurityGateLogIdParamSchema }),
    asyncHandler(getEquipmentMovement),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorize('equipmentMovement.edit'),
    validate({ params: SecurityGateLogIdParamSchema, body: CloseSecurityEquipmentMovementSchema }),
    asyncHandler(closeEquipmentMovement),
  );

  return router;
};
