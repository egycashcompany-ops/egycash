// «تعيين المناطق»'s calls (ADR-013): the banks to choose from, one bank's branches with the pricing
// area of each, and the save of what changed — all of it, or none.
import {
  type MarketingBranchAreaBankDto,
  type MarketingBranchAreaDto,
  type MarketingBranchAreasMeta,
  type PageMeta,
  type SaveMarketingBranchAreas,
  type SaveMarketingBranchAreasResultDto,
} from '@ecms/contracts';
import { buildQuery, get, getWithMeta, patch } from '../../../shared/lib/api-client';
import { type MarketingListParams } from './lists-api';

export const listBranchAreaBanks = (): Promise<MarketingBranchAreaBankDto[]> =>
  get<MarketingBranchAreaBankDto[]>('/marketing/branch-areas/banks');

export interface BranchAreasPage {
  items: MarketingBranchAreaDto[];
  meta: PageMeta & MarketingBranchAreasMeta;
}

export const listBranchAreas = async (
  bankId: string,
  params: MarketingListParams,
): Promise<BranchAreasPage> => {
  const { data, meta } = await getWithMeta<
    MarketingBranchAreaDto[],
    PageMeta & MarketingBranchAreasMeta
  >(`/marketing/branch-areas/banks/${bankId}${buildQuery(params)}`);
  const whole = {
    page: 1,
    pageSize: data.length,
    totalItems: data.length,
    totalPages: 1,
    unset: 0,
  };
  return { items: data, meta: meta ?? whole };
};

export const saveBranchAreas = (
  bankId: string,
  body: SaveMarketingBranchAreas,
): Promise<SaveMarketingBranchAreasResultDto> =>
  patch<SaveMarketingBranchAreasResultDto>(`/marketing/branch-areas/banks/${bankId}`, body);
