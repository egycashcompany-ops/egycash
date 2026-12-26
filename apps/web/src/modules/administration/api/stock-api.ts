// The stock's calls (ADR-013; P5 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/stock/stock.routes.ts` serves: what each store holds
// of each item, and the movements that made it so. Both only read: a document's own acts move the stock.
import {
  type AdministrationStockBalanceDto,
  type AdministrationStockMovementDto,
  type AdministrationStockMovementsMeta,
  type Paginated,
} from '@ecms/contracts';
import { buildQuery, getPage, getWithMeta } from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

export const listStockBalances = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationStockBalanceDto>> =>
  getPage<AdministrationStockBalanceDto>(`/administration/stock-balances${buildQuery(params)}`);

/** A page of movements whose `meta` says, for one item, how much of each kind the filters find. */
export interface StockMovementsPage {
  items: AdministrationStockMovementDto[];
  meta: AdministrationStockMovementsMeta;
}

/** Read with its own `meta`: `getPage` knows the page's alone, and would hide the totals. */
export const listStockMovements = async (
  params: AdministrationListParams,
): Promise<StockMovementsPage> => {
  const { data, meta } = await getWithMeta<
    AdministrationStockMovementDto[],
    AdministrationStockMovementsMeta
  >(`/administration/stock-movements${buildQuery(params)}`);
  const whole = {
    page: 1,
    pageSize: data.length,
    totalItems: data.length,
    totalPages: 1,
    totals: null,
  };
  return { items: data, meta: meta ?? whole };
};
