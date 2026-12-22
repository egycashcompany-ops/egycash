// /it/fingerprint-registration — HR's registration page. ONE key guards all of it, and
// every handler takes its scope from that same key, a transfer included: both of its machines have to
// be in that scope. There is no delete, rename, admin, settings or
// sync route here, and `itFingerprint.*` (IT's keys) opens none of these.
import { Router, type Request, type Response } from 'express';
import {
  CreateHrFpRequestSchema,
  CreateItFpTransferSchema,
  HR_FP_REGISTER,
  HrFpRequestParamSchema,
  HrFpTransferTargetsQuerySchema,
  ItFpMachineKeyParamSchema,
  ItFpPeopleQuerySchema,
  type CreateHrFpRequest,
  type CreateItFpTransfer,
  type HrFpTransferTargetsQuery,
  type ItFpPeopleQuery,
} from '@ecms/contracts';
import { authContext, authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, created, ok, validate, validated } from '../../../platform/web';
import { scopeSelector } from '../../../shared/types';
import { itFpRegistrationService as service } from './registration.service';

const scopeOf = (req: Request) => scopeSelector(authContext(req), HR_FP_REGISTER);

const getMachines = async (req: Request, res: Response): Promise<void> => {
  ok(res, await service.machines(scopeOf(req)));
};

const getPeople = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<never, ItFpPeopleQuery, { key: string }>(req);
  ok(res, await service.people(params.key, query.search, scopeOf(req)));
};

const getRecent = async (req: Request, res: Response): Promise<void> => {
  ok(res, await service.recent(scopeOf(req)));
};

const getRequest = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { id: string }>(req);
  ok(res, await service.request(params.id, scopeOf(req)));
};

const createRequest = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateHrFpRequest>(req);
  const { request, existing } = await service.create(authContext(req), body, scopeOf(req));
  if (existing) ok(res, request);
  else created(res, request);
};

const getTargets = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, HrFpTransferTargetsQuery>(req);
  ok(res, await service.transferTargets(query.fromMachineKey, query.userId, scopeOf(req)));
};

const getTransfers = async (req: Request, res: Response): Promise<void> => {
  ok(res, await service.transfers(scopeOf(req)));
};

const createTransfer = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateItFpTransfer>(req);
  created(res, await service.transfer(authContext(req), body, scopeOf(req)));
};

export const buildFingerprintRegistrationRouter = (): Router => {
  const router = Router();
  const guard = [authenticate, authorize(HR_FP_REGISTER)];
  router.get('/machines', ...guard, asyncHandler(getMachines));
  router.get(
    '/machines/:key/people',
    ...guard,
    validate({ params: ItFpMachineKeyParamSchema, query: ItFpPeopleQuerySchema }),
    asyncHandler(getPeople),
  );
  router.get('/requests', ...guard, asyncHandler(getRecent));
  router.get(
    '/requests/:id',
    ...guard,
    validate({ params: HrFpRequestParamSchema }),
    asyncHandler(getRequest),
  );
  router.post(
    '/requests',
    ...guard,
    validate({ body: CreateHrFpRequestSchema }),
    asyncHandler(createRequest),
  );
  router.get(
    '/transfers/targets',
    ...guard,
    validate({ query: HrFpTransferTargetsQuerySchema }),
    asyncHandler(getTargets),
  );
  router.get('/transfers', ...guard, asyncHandler(getTransfers));
  router.post(
    '/transfers',
    ...guard,
    validate({ body: CreateItFpTransferSchema }),
    asyncHandler(createTransfer),
  );
  return router;
};
