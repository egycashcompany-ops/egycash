// Thin HTTP mapping only (ADR-003) — /atm/standing-crew (docs/12-planning/atm-crew-board.md §22.7.1).
import { type Request, type Response } from 'express';
import { type AtmStandingCrewQuery, type SaveAtmStandingCrew } from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { ok, validated } from '../../../platform/web';
import { atmStandingCrewService } from './standing-crew.service';

export const getAtmStandingCrew = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, AtmStandingCrewQuery>(req);
  ok(res, await atmStandingCrewService.page(query, authContext(req)));
};

/** A write answers with the saved page in the same round trip, and how many rows it wrote. */
export const saveAtmStandingCrew = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SaveAtmStandingCrew>(req);
  ok(res, await atmStandingCrewService.save(body, authContext(req)));
};
