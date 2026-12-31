// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type SaveLeavePlan } from '@ecms/contracts';
import { ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { leavePlanService } from './leave-plan.service';

export const getMyLeavePlan = async (req: Request, res: Response): Promise<void> => {
  ok(res, await leavePlanService.mine(authContext(req)));
};

export const saveMyLeavePlan = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SaveLeavePlan, never, never>(req);
  ok(res, await leavePlanService.saveMine(authContext(req), body));
};

export const listTeamLeavePlans = async (req: Request, res: Response): Promise<void> => {
  ok(res, await leavePlanService.team(authContext(req)));
};
