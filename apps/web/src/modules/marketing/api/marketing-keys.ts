// The module's query keys (ADR-013), after Administrative Affairs': `['marketing', feature, kind,
// params]`. The realtime rows repeat the three prefixes as literals
// (`platform/realtime/invalidation-registry.ts` imports nothing). What waits to be linked sits under
// `clients`, since every link made or removed moves a row in or out of it.
import { detailKey, featureKey, listKey } from '../../../shared/lib/query-keys';

const MARKETING_MODULE = 'marketing';

export const marketingKeys = {
  clients: featureKey(MARKETING_MODULE, 'clients'),
  lists: featureKey(MARKETING_MODULE, 'lists'),
  branchAreas: featureKey(MARKETING_MODULE, 'branchAreas'),
} as const;

/** The three lists of «البيانات المرجعية», by the word the page's tabs and the API's paths go by. */
export const MARKETING_LISTS = ['services', 'areas', 'paperKinds'] as const;
export type MarketingList = (typeof MARKETING_LISTS)[number];

export const clientListKey = (params: object): readonly unknown[] =>
  listKey(MARKETING_MODULE, 'clients', params);

export const clientKey = (id: string): readonly unknown[] =>
  detailKey(MARKETING_MODULE, 'clients', id);

export const unlinkedRowsKey = (): readonly unknown[] =>
  listKey(MARKETING_MODULE, 'clients', { unlinked: true });

export const rowListKey = (list: MarketingList, params: object): readonly unknown[] =>
  listKey(MARKETING_MODULE, 'lists', { list, ...params });

/** A list read whole, for a select. */
export const wholeListKey = (list: MarketingList): readonly unknown[] =>
  listKey(MARKETING_MODULE, 'lists', { list, whole: true });

export const branchAreaBanksKey = (): readonly unknown[] =>
  listKey(MARKETING_MODULE, 'branchAreas', { banks: true });

export const branchAreaListKey = (bankId: string, params: object): readonly unknown[] =>
  listKey(MARKETING_MODULE, 'branchAreas', { bankId, ...params });
