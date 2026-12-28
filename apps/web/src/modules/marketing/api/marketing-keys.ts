// The module's query keys (ADR-013), after Administrative Affairs': `['marketing', feature, kind,
// params]`. The realtime rows repeat the prefixes as literals
// (`platform/realtime/invalidation-registry.ts` imports nothing). What waits to be linked sits under
// `clients`, since every link made or removed moves a row in or out of it. An annex and a price table
// sit under `contracts`: an act on any of the three can change what the other two show.
import { type MarketingAgreementKind } from '@ecms/contracts';
import { detailKey, featureKey, listKey } from '../../../shared/lib/query-keys';

const MARKETING_MODULE = 'marketing';

export const marketingKeys = {
  clients: featureKey(MARKETING_MODULE, 'clients'),
  contracts: featureKey(MARKETING_MODULE, 'contracts'),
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

export const contractListKey = (params: object): readonly unknown[] =>
  listKey(MARKETING_MODULE, 'contracts', params);

/** A contract's page and an annex's: two kinds of document, each by its own id. */
export const agreementKey = (kind: MarketingAgreementKind, id: string): readonly unknown[] =>
  detailKey(MARKETING_MODULE, 'contracts', `${kind}:${id}`);

export const priceTableKey = (id: string): readonly unknown[] =>
  detailKey(MARKETING_MODULE, 'contracts', `prices:${id}`);
