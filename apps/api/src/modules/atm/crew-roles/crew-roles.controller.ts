// Thin HTTP mapping only (ADR-003) — /atm/crew-roles (docs/12-planning/atm-crew-board.md §9.1).
import { type Request, type Response } from 'express';
import {
  type AtmCrewRolesQuery,
  type SetAtmCrewNickname,
  type SetAtmCrewRole,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { atmCrewRolesService } from './crew-roles.service';

export const listAtmCrewRoles = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, AtmCrewRolesQuery>(req);
  ok(res, await atmCrewRolesService.list(query, authContext(req)));
};

export const setAtmCrewRole = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<SetAtmCrewRole, never, { employeeId: string }>(req);
  ok(res, await atmCrewRolesService.set(params.employeeId, body, authContext(req)));
};

export const setAtmCrewNickname = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<SetAtmCrewNickname, never, { employeeId: string }>(req);
  ok(res, await atmCrewRolesService.setNickname(params.employeeId, body, authContext(req)));
};
