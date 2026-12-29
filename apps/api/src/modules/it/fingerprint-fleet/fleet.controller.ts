// Thin HTTP mapping only (ADR-003) for IT › Fingerprint machines.
import { type Request, type Response } from 'express';
import {
  IT_FP_MANAGE,
  IT_FP_OPERATE,
  IT_FP_TRANSFER,
  IT_FP_VIEW,
  type AssignItFpServerBranch,
  type CreateItFpCommand,
  type CreateItFpMachine,
  type CreateItFpTransfer,
  type ItFpAgentRecords,
  type ItFpRecordsQuery,
  type ItFpActivityQuery,
  type ItFpAgentPeople,
  type ItFpAgentReport,
  type ItFpPeopleQuery,
  type ItFpSearchPeopleQuery,
  type ItFpRemovalsLiveQuery,
  type ItFpRemovalsQuery,
  type RemoveItFpLeavers,
  type RetryItFpRemovals,
  type SkipItFpRemoval,
  type StopItFpRemovals,
  type UpdateItFpLeaverPolicy,
  type UpdateItFpSchedule,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { cryptoService } from '../../../platform/crypto/crypto.service';
import { created, noContent, ok, validated } from '../../../platform/web';
import { ForbiddenError } from '../../../shared/errors';
import { hasPermission, scopeSelector } from '../../../shared/types';
import { itFingerprintFleetService as service } from './fleet.service';
import { itFpLeaversService as leavers } from './leavers.service';

const viewScope = (req: Request) => scopeSelector(authContext(req), IT_FP_VIEW);

/** A branch server's report: its machines and outcomes in, its next commands out. */
export const agentReport = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<ItFpAgentReport>(req);
  ok(res, await service.report(authContext(req), body));
};

/** One machine's people, sent when ECMS asked for them. */
export const agentPeople = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<ItFpAgentPeople>(req);
  await service.people(authContext(req), body);
  noContent(res);
};

/** One machine's scans of one day, sent when a machine page asked for them. */
export const agentRecords = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<ItFpAgentRecords>(req);
  await service.records(authContext(req), body);
  noContent(res);
};

const canMove = (req: Request): boolean => hasPermission(authContext(req), IT_FP_TRANSFER) && cryptoService.available();

/** One machine, for its own page. */
export const getMachine = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { key: string }>(req);
  ok(res, await service.machine(params.key, viewScope(req), canMove(req)));
};

/** That machine's scans of one day (asks its branch server for a fresh copy when needed). */
export const getMachineRecords = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<never, ItFpRecordsQuery, { key: string }>(req);
  ok(res, await service.machineRecords(params.key, query.date, viewScope(req)));
};

/** Every machine the reader can see, with its server, branch and figures. */
export const getFleet = async (req: Request, res: Response): Promise<void> => {
  ok(res, await service.fleet(viewScope(req), hasPermission(authContext(req), IT_FP_TRANSFER) && cryptoService.available()));
};

export const getMachinePeople = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<never, ItFpPeopleQuery, { key: string }>(req);
  ok(res, await service.machinePeople(params.key, query.search, viewScope(req)));
};

export const searchPeople = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ItFpSearchPeopleQuery>(req);
  ok(res, await service.searchPeople(query.search, viewScope(req)));
};

export const getActivity = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ItFpActivityQuery>(req);
  ok(res, await service.activity(query, viewScope(req)));
};

/**
 * Sync rides `itFingerprint.operate`; the person actions ride `itFingerprint.manage`. The router
 * admits either grant, and the action's OWN grant decides here, under its own scope.
 */
export const createCommand = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateItFpCommand>(req);
  const ctx = authContext(req);
  const key = body.kind === 'sync' || body.kind === 'set_time' ? IT_FP_OPERATE : IT_FP_MANAGE;
  if (!hasPermission(ctx, key)) throw new ForbiddenError(`this action needs ${key}`);
  // The same action already on its way answers with that one (200): nothing new was queued.
  const { command, existing } = await service.command(ctx, body, scopeSelector(ctx, key));
  if (existing) ok(res, command);
  else created(res, command);
};

export const createTransfer = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateItFpTransfer>(req);
  const ctx = authContext(req);
  created(res, await service.transfer(ctx, body, scopeSelector(ctx, IT_FP_TRANSFER)));
};

/** «adding machine»: a new machine on a branch server that already reports. */
export const createMachine = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateItFpMachine>(req);
  const ctx = authContext(req);
  created(res, await service.addMachine(ctx, body, scopeSelector(ctx, IT_FP_MANAGE)));
};

/** File a branch server under an ECMS branch. */
export const assignServerBranch = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<AssignItFpServerBranch, never, { serverId: string }>(req);
  const ctx = authContext(req);
  ok(res, await service.assignBranch(ctx, params.serverId, body.branchId, scopeSelector(ctx, IT_FP_MANAGE)));
};

/** New automatic-sync times for a branch server (carried out by it on its next report). */
export const setServerSchedule = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<UpdateItFpSchedule, never, { serverId: string }>(req);
  const ctx = authContext(req);
  created(res, await service.setSchedule(ctx, params.serverId, body, scopeSelector(ctx, IT_FP_MANAGE)));
};

/** Forget a machine whose branch server is offline (ECMS only; it comes back if reported again). */
export const forgetMachine = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { key: string }>(req);
  const ctx = authContext(req);
  await service.forgetMachine(ctx, params.key, scopeSelector(ctx, IT_FP_MANAGE));
  noContent(res);
};

// ── Leavers check ─────────────────────────────────────────────────────────────────────────────
//
// Reading the check and the history rides `itFingerprint.view`; every act — removing, trying
// again, skipping, approving, putting a person back, deleting a kept backup, and the automatic
// switch — rides `itFingerprint.manage`. The router enforces that, and each handler takes its
// scope from the key it was authorized under, so a branch-scoped holder acts only where their
// grant reaches.

const manageScope = (req: Request) => scopeSelector(authContext(req), IT_FP_MANAGE);

/** «Check now»: the list, rebuilt at this moment from the machines, HR and the enrolments. */
export const getLeaversCheck = async (req: Request, res: Response): Promise<void> => {
  ok(res, await leavers.check(viewScope(req)));
};

/** The queue and the history: what is waiting, what went, and what failed. */
export const getRemovals = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ItFpRemovalsQuery>(req);
  ok(res, await leavers.removals(query, viewScope(req)));
};

/** How far each machine is, and what changed since the page last asked. */
export const getRemovalsLive = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ItFpRemovalsLiveQuery>(req);
  ok(res, await leavers.live(query, viewScope(req)));
};

/** The automatic mode as it stands. Read on `view`; only `manage` may change it. */
export const getLeaverPolicy = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await leavers.policy());
};

export const setLeaverPolicy = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<UpdateItFpLeaverPolicy>(req);
  ok(res, await leavers.setPolicy(authContext(req), body));
};

/**
 * «Run a dry run now» — what the 02:00 sweep WOULD do, without waiting for 02:00.
 *
 * `dryRunOnly` is set HERE and read from nowhere else. The body carries no flag to forge and the
 * stored policy is not consulted for it, so this route cannot perform a real removal however it is
 * called — which is the promise the button makes and the one place to keep it.
 */
export const runLeaversDryRun = async (req: Request, res: Response): Promise<void> => {
  void manageScope(req); // the grant is checked by the router; the scope is not read by a whole-fleet run
  ok(res, await leavers.sweep(new Date(), { dryRunOnly: true }));
};

/**
 * «Remove selected.» Answers with one outcome per item, in the order they were sent — queued, or
 * refused with the reason. A refusal of one person never fails the press for the rest.
 */
export const removeLeavers = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<RemoveItFpLeavers>(req);
  created(res, await leavers.remove(authContext(req), body, manageScope(req)));
};

/** «Retry all failed»: with `preview` it only says how many would go, and why the others would not. */
export const retryFailedRemovals = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<RetryItFpRemovals>(req);
  ok(res, await leavers.retryFailed(authContext(req), body, manageScope(req)));
};

/** «Stop»: people whose turn has not come stay on their machine; the ones in progress finish. */
export const stopRemovals = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<StopItFpRemovals>(req);
  ok(res, await leavers.stop(authContext(req), body, manageScope(req)));
};

export const retryRemoval = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { id: string }>(req);
  ok(res, await leavers.retry(authContext(req), params.id, manageScope(req)));
};

/** «Skip this person» — and the undo, which the same body carries. */
export const skipRemoval = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<SkipItFpRemoval, never, { id: string }>(req);
  ok(res, await leavers.skip(authContext(req), params.id, body.on, manageScope(req)));
};

/** Let one person out of a run the safety limit parked. */
export const approveRemoval = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { id: string }>(req);
  ok(res, await leavers.approve(authContext(req), params.id, manageScope(req)));
};

/** Put the person back on the machine from the saved fingerprints — the rehire case. */
export const restoreRemoval = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { id: string }>(req);
  ok(res, await leavers.restore(authContext(req), params.id, manageScope(req)));
};

/**
 * Delete one removal's saved fingerprints.
 *
 * Nothing deletes a backup on its own — they are kept indefinitely by the owner's instruction — so
 * this is the only door, it is audited, and it cannot be undone.
 */
export const deleteRemovalBackup = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { id: string }>(req);
  ok(res, await leavers.deleteBackup(authContext(req), params.id, manageScope(req)));
};
