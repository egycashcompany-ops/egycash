// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CloseSecurityEquipmentMovement,
  type CloseSecurityVisitorVisit,
  type ListSecurityEquipmentMovementsQuery,
  type ListSecurityVisitorVisitsQuery,
  type OpenSecurityEquipmentMovement,
  type OpenSecurityVisitorVisit,
  type UpdateSecurityVisitorVisit,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, ok, validated } from '../../../platform/web';
import { securityGateLogService } from './gate-log.service';

type IdParam = { id: string };

export const listVisitorVisits = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityVisitorVisitsQuery>(req);
  const page = await securityGateLogService.listVisits(authContext(req), query);
  ok(res, page.items, page.meta);
};

export const getVisitorVisit = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await securityGateLogService.getVisit(authContext(req), params.id));
};

export const openVisitorVisit = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OpenSecurityVisitorVisit>(req);
  created(res, await securityGateLogService.openVisit(authContext(req), body));
};

export const closeVisitorVisit = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CloseSecurityVisitorVisit, never, IdParam>(req);
  ok(res, await securityGateLogService.closeVisit(authContext(req), params.id, body));
};

export const updateVisitorVisit = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateSecurityVisitorVisit, never, IdParam>(req);
  ok(res, await securityGateLogService.updateVisit(authContext(req), params.id, body));
};

export const listEquipmentMovements = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityEquipmentMovementsQuery>(req);
  const page = await securityGateLogService.listMovements(authContext(req), query);
  ok(res, page.items, page.meta);
};

export const getEquipmentMovement = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await securityGateLogService.getMovement(authContext(req), params.id));
};

export const openEquipmentMovement = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OpenSecurityEquipmentMovement>(req);
  created(res, await securityGateLogService.openMovement(authContext(req), body));
};

export const closeEquipmentMovement = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CloseSecurityEquipmentMovement, never, IdParam>(req);
  ok(res, await securityGateLogService.closeMovement(authContext(req), params.id, body));
};
