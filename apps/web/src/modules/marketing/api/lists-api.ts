// The three short lists' calls (ADR-013): services, pricing areas and paper kinds, one shape of
// endpoint each. No row is deleted: `isActive: false` on the PATCH retires it.
import {
  type CreateMarketingArea,
  type CreateMarketingListRow,
  type CreateMarketingService,
  type MarketingAreaDto,
  type MarketingListRowDto,
  type MarketingServiceDto,
  type Paginated,
  type UpdateMarketingListRow,
} from '@ecms/contracts';
import { buildQuery, getPage, patch, post } from '../../../shared/lib/api-client';
import { type MarketingList } from './marketing-keys';

export interface MarketingListParams {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  search?: string | undefined;
  isActive?: boolean | undefined;
  [key: string]: string | number | boolean | undefined;
}

/** A row of any of the three; a service carries its line, and an area the one around it. */
export type MarketingRow = MarketingListRowDto &
  Partial<
    Pick<MarketingServiceDto, 'line'> & Pick<MarketingAreaDto, 'insideAreaId' | 'insideAreaName'>
  >;

const PATHS: Readonly<Record<MarketingList, string>> = {
  services: '/marketing/services',
  areas: '/marketing/areas',
  paperKinds: '/marketing/paper-kinds',
};

export const listRows = (
  list: MarketingList,
  params: MarketingListParams,
): Promise<Paginated<MarketingRow>> => getPage<MarketingRow>(`${PATHS[list]}${buildQuery(params)}`);

export const createRow = (
  list: MarketingList,
  body: CreateMarketingListRow | CreateMarketingService | CreateMarketingArea,
): Promise<MarketingRow> => post<MarketingRow>(PATHS[list], body);

export const updateRow = (
  list: MarketingList,
  id: string,
  body: UpdateMarketingListRow,
): Promise<MarketingRow> => patch<MarketingRow>(`${PATHS[list]}/${id}`, body);

/** The most rows a page of the API holds. */
const WHOLE_PAGE = 100;

/** Every row of a list, retired ones too, page after page: a select reads its list whole. */
export const readWholeList = async (list: MarketingList): Promise<MarketingRow[]> => {
  const rows: MarketingRow[] = [];
  for (let page = 1; ; page += 1) {
    const { items, meta } = await listRows(list, {
      page,
      pageSize: WHOLE_PAGE,
      sortBy: 'sortOrder',
      sortDir: 'asc',
    });
    rows.push(...items);
    if (page >= meta.totalPages) return rows;
  }
};
