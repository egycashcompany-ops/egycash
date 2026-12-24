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
  ItFpRemovalParamSchema,
  ItFpRemovalsLiveQuerySchema,
  ItFpRemovalsQuerySchema,
  RemoveItFpLeaversSchema,
  RetryItFpRemovalsSchema,
  SkipItFpRemovalSchema,
  StopItFpRemovalsSchema,
  UpdateItFpLeaverPolicySchema,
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
  approveRemoval,
  deleteRemovalBackup,
  getLeaverPolicy,
  getLeaversCheck,
  getRemovals,
  getRemovalsLive,
  removeLeavers,
  restoreRemoval,
  retryFailedRemovals,
  retryRemoval,
  runLeaversDryRun,
  searchPeople,
  setLeaverPolicy,
  setServerSchedule,
  skipRemoval,
  stopRemovals,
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

  // ── Leavers check ──────────────────────────────────────────────────────────────────────────
  //
  // The list and the history are READS, on `.view` like the rest of the dashboard. Everything that
  // changes a machine or the automatic mode is on `.manage` — enforced here, not by hiding a
  // button, and the service takes its scope from that same key.
  //
  // '/leavers/dry-run' is a POST on `.manage` although it changes nothing: it is the automatic
  // mode's rehearsal, it reads the whole fleet, and it belongs to whoever may work the switch.
  //
  // These literal paths are declared after '/machines/:key' and are not reached by it: Express
  // matches '/leavers' and '/removals' as their own routes, and the key matcher only ever sees a
  // path under '/machines'.
  router.get('/leavers', authenticate, authorize(IT_FP_VIEW), asyncHandler(getLeaversCheck));
  router.get('/leavers/policy', authenticate, authorize(IT_FP_VIEW), asyncHandler(getLeaverPolicy));
  router.put(
    '/leavers/policy',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ body: UpdateItFpLeaverPolicySchema }),
    asyncHandler(setLeaverPolicy),
  );
  router.post('/leavers/dry-run', authenticate, authorize(IT_FP_MANAGE), asyncHandler(runLeaversDryRun));
  router.get('/removals', authenticate, authorize(IT_FP_VIEW), validate({ query: ItFpRemovalsQuerySchema }), asyncHandler(getRemovals));
  router.post('/removals', authenticate, authorize(IT_FP_MANAGE), validate({ body: RemoveItFpLeaversSchema }), asyncHandler(removeLeavers));
  router.get('/removals/live', authenticate, authorize(IT_FP_VIEW), validate({ query: ItFpRemovalsLiveQuerySchema }), asyncHandler(getRemovalsLive));
  router.post(
    '/removals/retry-failed',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ body: RetryItFpRemovalsSchema }),
    asyncHandler(retryFailedRemovals),
  );
  router.post('/removals/stop', authenticate, authorize(IT_FP_MANAGE), validate({ body: StopItFpRemovalsSchema }), asyncHandler(stopRemovals));
  router.post(
    '/removals/:id/retry',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ params: ItFpRemovalParamSchema }),
    asyncHandler(retryRemoval),
  );
  router.post(
    '/removals/:id/skip',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ params: ItFpRemovalParamSchema, body: SkipItFpRemovalSchema }),
    asyncHandler(skipRemoval),
  );
  router.post(
    '/removals/:id/approve',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ params: ItFpRemovalParamSchema }),
    asyncHandler(approveRemoval),
  );
  router.post(
    '/removals/:id/restore',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ params: ItFpRemovalParamSchema }),
    asyncHandler(restoreRemoval),
  );
  router.delete(
    '/removals/:id/backup',
    authenticate,
    authorize(IT_FP_MANAGE),
    validate({ params: ItFpRemovalParamSchema }),
    asyncHandler(deleteRemovalBackup),
  );

  return router;
};
