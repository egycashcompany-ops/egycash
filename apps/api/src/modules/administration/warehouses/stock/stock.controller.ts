// Thin HTTP mapping only (ADR-003): the stock's two lists, and the file of each. The movements' `meta`
// carries the totals of one item beside its page.
import { type Request, type Response } from 'express';
import {
  type ExportAdministrationStockBalancesQuery,
  type ExportAdministrationStockMovementsQuery,
  type ListAdministrationStockBalancesQuery,
  type ListAdministrationStockMovementsQuery,
} from '@ecms/contracts';
import { ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import {
  toAdministrationStockBalanceDto,
  toAdministrationStockMovementDto,
} from '../../administration.mappers';
import { streamStockBalanceExport, streamStockMovementExport } from './stock-export';
import { administrationStockService as service } from './stock.service';

export const listAdministrationStockBalances = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<unknown, ListAdministrationStockBalancesQuery>(req);
  const { page, labels } = await service.balances(query, authContext(req));
  okPage(res, page, (row) => toAdministrationStockBalanceDto(row, labels));
};

/** What the stores hold as a file, within the caller's `.export` reach. */
export const exportAdministrationStockBalances = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ExportAdministrationStockBalancesQuery>(req);
  const ctx = authContext(req);
  await streamStockBalanceExport(
    res,
    await service.balancesToExport(query, ctx),
    query,
    ctx.locale,
  );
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

/** The movements as a file, within the caller's `.export` reach. */
export const exportAdministrationStockMovements = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ExportAdministrationStockMovementsQuery>(req);
  const ctx = authContext(req);
  await streamStockMovementExport(res, service.movementsToExport(query, ctx), query, ctx.locale);
};
