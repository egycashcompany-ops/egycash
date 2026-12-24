// A price table's calls (ADR-013), one per endpoint of
// `apps/api/src/modules/marketing/price-tables/price-table.routes.ts`. A table is saved whole.
import {
  type MarketingPriceTableDto,
  type RebaseMarketingPriceTable,
  type SaveMarketingPriceTable,
} from '@ecms/contracts';
import { get, post, put } from '../../../shared/lib/api-client';

export const getPriceTable = (id: string): Promise<MarketingPriceTableDto> =>
  get<MarketingPriceTableDto>(`/marketing/price-tables/${id}`);

export const savePriceTable = (
  id: string,
  body: SaveMarketingPriceTable,
): Promise<MarketingPriceTableDto> =>
  put<MarketingPriceTableDto>(`/marketing/price-tables/${id}`, body);

/** The table copied again from the contract's latest on its day, raised when asked. */
export const rebasePriceTable = (
  id: string,
  body: RebaseMarketingPriceTable,
): Promise<MarketingPriceTableDto> =>
  post<MarketingPriceTableDto>(`/marketing/price-tables/${id}/base`, body);
