// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateSecurityWeapon,
  type HandOverSecurityWeapon,
  type ListSecurityWeaponsQuery,
  type ReturnSecurityWeapon,
  type UpdateSecurityWeapon,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, noContent, ok, validated } from '../../../platform/web';
import { securityWeaponService } from './weapon.service';

type IdParam = { id: string };

export const listWeapons = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityWeaponsQuery>(req);
  const page = await securityWeaponService.list(query, authContext(req));
  ok(res, page.items, page.meta);
};

export const listWeaponFilterOptions = async (req: Request, res: Response): Promise<void> => {
  ok(res, await securityWeaponService.filterOptions(authContext(req)));
};

export const getWeapon = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await securityWeaponService.get(params.id, authContext(req)));
};

export const createWeapon = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateSecurityWeapon>(req);
  created(res, await securityWeaponService.create(body, authContext(req)));
};

export const updateWeapon = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateSecurityWeapon, never, IdParam>(req);
  ok(res, await securityWeaponService.update(params.id, body, authContext(req)));
};

export const handOverWeapon = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<HandOverSecurityWeapon, never, IdParam>(req);
  ok(res, await securityWeaponService.handOver(params.id, body, authContext(req)));
};

export const returnWeapon = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ReturnSecurityWeapon, never, IdParam>(req);
  ok(res, await securityWeaponService.takeBack(params.id, body, authContext(req)));
};

export const deleteWeapon = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await securityWeaponService.remove(params.id, authContext(req));
  noContent(res);
};
