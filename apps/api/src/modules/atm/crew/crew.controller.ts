// Thin HTTP mapping only (ADR-003) — /atm/crew-board (docs/12-planning/atm-crew-board.md §8.9) and
// /atm/my-crew (§25).
import { type Request, type Response } from 'express';
import {
  type AtmCrewBoardQuery,
  type AtmCrewStandingQuery,
  type SaveAtmCrewPlan,
  type SetAtmCrewRelease,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { atmCrewReleaseService } from './crew-release.service';
import { atmCrewService } from './crew.service';
import { myAtmCrewService } from './my-crew.service';

export const getAtmCrewContext = async (req: Request, res: Response): Promise<void> => {
  ok(res, await atmCrewService.context(authContext(req)));
};

export const getAtmCrewBoard = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, AtmCrewBoardQuery>(req);
  ok(res, await atmCrewService.board(query, authContext(req)));
};

export const getAtmCrewStanding = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, AtmCrewStandingQuery>(req);
  ok(res, await atmCrewService.standing(query, authContext(req)));
};

/** A write answers with the saved board in the same round trip, and how many rows it wrote. */
export const planAtmCrew = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SaveAtmCrewPlan>(req);
  ok(res, await atmCrewService.plan(body, authContext(req)));
};

/** «وقت نزول التشغيلة» of a branch, as it stands after the write (§25). */
export const setAtmCrewRelease = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SetAtmCrewRelease>(req);
  ok(res, await atmCrewReleaseService.set(body, authContext(req)));
};

/** «تشغيلتي» — the caller's own days; the token says whose (§25). */
export const getMyAtmCrew = async (req: Request, res: Response): Promise<void> => {
  ok(res, await myAtmCrewService.mine(authContext(req).userId));
};
