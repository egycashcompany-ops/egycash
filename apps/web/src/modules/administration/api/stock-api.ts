// The stock's calls (ADR-013; P5 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/stock/stock.routes.ts` serves: what each store holds
// of each item, and the movements that made it so, each a list and the file of what the list finds (P5.W6a).
// Every one only reads: a document's own acts move the stock.
import {
  cairoYmd,
  type AdministrationStockBalanceDto,
  type AdministrationStockMovementDto,
  type AdministrationStockMovementsMeta,
  type Paginated,
} from '@ecms/contracts';
import { buildQuery, downloadExport, getPage, getWithMeta } from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

export const listStockBalances = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationStockBalanceDto>> =>
  getPage<AdministrationStockBalanceDto>(`/administration/stock-balances${buildQuery(params)}`);

/**
 * Every balance the list's filters find, written to a file by the server and named by the Cairo day as it
 * names it. The filters go without the list's page, which this query refuses.
 */
export const exportStockBalances = (filters: AdministrationListParams): Promise<void> =>
  downloadExport(
    `/administration/stock-balances/export${buildQuery(filters)}`,
    `stock-balances-${cairoYmd(new Date())}.csv`,
  );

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

/** The same of the movements, which are always of a period: its two days are among the filters. */
export const exportStockMovements = (filters: AdministrationListParams): Promise<void> =>
  downloadExport(
    `/administration/stock-movements/export${buildQuery(filters)}`,
    `stock-movements-${cairoYmd(new Date())}.csv`,
  );
