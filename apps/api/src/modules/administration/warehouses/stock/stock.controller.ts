// Thin HTTP mapping only (ADR-003): the stock's two lists. The movements' `meta` carries the totals of
// one item beside its page.
import { type Request, type Response } from 'express';
import {
  type ListAdministrationStockBalancesQuery,
  type ListAdministrationStockMovementsQuery,
} from '@ecms/contracts';
import { ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import {
  toAdministrationStockBalanceDto,
  toAdministrationStockMovementDto,
} from '../../administration.mappers';
import { administrationStockService as service } from './stock.service';

export const listAdministrationStockBalances = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<unknown, ListAdministrationStockBalancesQuery>(req);
  const { page, labels } = await service.balances(query, authContext(req));
  okPage(res, page, (row) => toAdministrationStockBalanceDto(row, labels));
};

export const listAdministrationStockMovements = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<unknown, ListAdministrationStockMovementsQuery>(req);
  const { rows, meta, labels } = await service.movements(query, authContext(req));
  ok(
    res,
    rows.map((row) => toAdministrationStockMovementDto(row, labels)),
    meta,
  );
};
