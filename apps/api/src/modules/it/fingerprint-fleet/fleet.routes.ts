// IT › Fingerprint machines routes. Two audiences, never mixed:
//   /agent/*  the branch servers, as their ECMS link accounts (`itFingerprint.agent` and nothing else)
//   the rest  the dashboard: reads on `itFingerprint.view`, sync on `.operate`, person actions on
//             `.manage`, moves between branches on `.transfer`
// The literal segments come before '/:key', so the key matcher never swallows them.
import { Router } from 'express';
import {
  AssignItFpServerBranchSchema,
  CreateItFpCommandSchema,
  CreateItFpMachineSchema,
  CreateItFpTransferSchema,
  IT_FP_AGENT,
  IT_FP_MANAGE,
  IT_FP_OPERATE,
  IT_FP_TRANSFER,
  IT_FP_VIEW,
  ItFpActivityQuerySchema,
  ItFpAgentPeopleSchema,
  ItFpAgentRecordsSchema,
  ItFpAgentReportSchema,
  ItFpMachineKeyParamSchema,
  ItFpPeopleQuerySchema,
  ItFpRecordsQuerySchema,
  ItFpSearchPeopleQuerySchema,
  ItFpServerParamSchema,
  UpdateItFpScheduleSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize, authorizeAny } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  agentPeople,
  agentRecords,
  agentReport,
  assignServerBranch,
  createCommand,
  createMachine,
  createTransfer,
  forgetMachine,
  getActivity,
  getFleet,
  getMachine,
  getMachinePeople,
  getMachineRecords,
  searchPeople,
  setServerSchedule,
} from './fleet.controller';

export const buildItFingerprintFleetRouter = (): Router => {
  const router = Router();

  router.post('/agent/report', authenticate, authorize(IT_FP_AGENT), validate({ body: ItFpAgentReportSchema }), asyncHandler(agentReport));
  router.put('/agent/people', authenticate, authorize(IT_FP_AGENT), validate({ body: ItFpAgentPeopleSchema }), asyncHandler(agentPeople));
  router.put('/agent/records', authenticate, authorize(IT_FP_AGENT), validate({ body: ItFpAgentRecordsSchema }), asyncHandler(agentRecords));

  router.get('/machines', authenticate, authorize(IT_FP_VIEW), asyncHandler(getFleet));
  router.get('/people', authenticate, authorize(IT_FP_VIEW), validate({ query: ItFpSearchPeopleQuerySchema }), asyncHandler(searchPeople));
  router.get('/activity', authenticate, authorize(IT_FP_VIEW), validate({ query: ItFpActivityQuerySchema }), asyncHandler(getActivity));
  router.post('/machines', authenticate, authorize(IT_FP_MANAGE), validate({ body: CreateItFpMachineSchema }), asyncHandler(createMachine));
  router.put(
    '/servers/:serverId/branch',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ params: ItFpServerParamSchema, body: AssignItFpServerBranchSchema }),
    asyncHandler(assignServerBranch),
  );
  router.put(
    '/servers/:serverId/schedule',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ params: ItFpServerParamSchema, body: UpdateItFpScheduleSchema }),
    asyncHandler(setServerSchedule),
  );
  router.get('/machines/:key', authenticate, authorize(IT_FP_VIEW), validate({ params: ItFpMachineKeyParamSchema }), asyncHandler(getMachine));
  router.delete('/machines/:key', authenticate, authorize(IT_FP_MANAGE), validate({ params: ItFpMachineKeyParamSchema }), asyncHandler(forgetMachine));
  router.get(
    '/machines/:key/records',
    authenticate,
    authorize(IT_FP_VIEW),
    validate({ params: ItFpMachineKeyParamSchema, query: ItFpRecordsQuerySchema }),
    asyncHandler(getMachineRecords),
  );
  router.get(
    '/machines/:key/people',
    authenticate,
    authorize(IT_FP_VIEW),
    validate({ params: ItFpMachineKeyParamSchema, query: ItFpPeopleQuerySchema }),
    asyncHandler(getMachinePeople),
  );
  router.post('/commands', authenticate, authorizeAny(IT_FP_OPERATE, IT_FP_MANAGE), validate({ body: CreateItFpCommandSchema }), asyncHandler(createCommand));
  router.post('/transfers', authenticate, authorize(IT_FP_TRANSFER), validate({ body: CreateItFpTransferSchema }), asyncHandler(createTransfer));

  return router;
};
