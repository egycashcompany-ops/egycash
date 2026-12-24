// TanStack Query hooks for «تعيين المناطق» (ADR-013).
import { useQuery } from '@tanstack/react-query';
import { ErrorCodes, type SaveMarketingBranchAreas } from '@ecms/contracts';
import { useRecordWrite } from '../../../shared/lib/record-write';
import * as api from './branch-areas-api';
import { type MarketingListParams } from './lists-api';
import { branchAreaBanksKey, branchAreaListKey, marketingKeys } from './marketing-keys';

export const useBranchAreaBanks = () =>
  useQuery({ queryKey: branchAreaBanksKey(), queryFn: api.listBranchAreaBanks });

export const useBranchAreas = (bankId: string, params: MarketingListParams) =>
  useQuery({
    queryKey: branchAreaListKey(bankId, params),
    queryFn: () => api.listBranchAreas(bankId, params),
    // The page before is kept while the next one loads; another bank's branches are not this one's.
    placeholderData: (prev, query) =>
      (query?.queryKey[3] as { bankId?: string } | undefined)?.bankId === bankId ? prev : undefined,
    enabled: bankId !== '',
  });

/** Refusals that mean the page is behind: an area set meanwhile, an area retired, a branch gone. */
const REREAD_ON = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.MARKETING_RETIRED_REFERENCE,
  ErrorCodes.MARKETING_SOURCE_ROW_UNKNOWN,
];

export const useSaveBranchAreas = () =>
  useRecordWrite(
    ({ bankId, body }: { bankId: string; body: SaveMarketingBranchAreas }) =>
      api.saveBranchAreas(bankId, body),
    [marketingKeys.branchAreas, marketingKeys.lists],
    REREAD_ON,
  );
