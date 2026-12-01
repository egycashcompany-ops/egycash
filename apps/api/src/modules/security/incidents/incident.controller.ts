// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type ListSecurityIncidentsQuery,
  type MoveSecurityIncident,
  type OpenSecurityIncident,
  type UpdateSecurityIncident,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, ok, validated } from '../../../platform/web';
import { securityIncidentService } from './incident.service';

type IdParam = { id: string };

export const listSecurityIncidents = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityIncidentsQuery>(req);
  const page = await securityIncidentService.list(authContext(req), query);
  ok(res, page.items, page.meta);
};

export const getSecurityIncident = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await securityIncidentService.get(authContext(req), params.id));
};

export const openSecurityIncident = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OpenSecurityIncident>(req);
  created(res, await securityIncidentService.open(authContext(req), body));
};

export const updateSecurityIncident = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateSecurityIncident, never, IdParam>(req);
  ok(res, await securityIncidentService.update(authContext(req), params.id, body));
};

export const moveSecurityIncident = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<MoveSecurityIncident, never, IdParam>(req);
  ok(res, await securityIncidentService.move(authContext(req), params.id, body));
};
