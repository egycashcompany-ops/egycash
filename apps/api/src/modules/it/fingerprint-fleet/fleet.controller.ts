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
  type UpdateItFpSchedule,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { cryptoService } from '../../../platform/crypto/crypto.service';
import { created, noContent, ok, validated } from '../../../platform/web';
import { ForbiddenError } from '../../../shared/errors';
import { hasPermission, scopeSelector } from '../../../shared/types';
import { itFingerprintFleetService as service } from './fleet.service';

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
