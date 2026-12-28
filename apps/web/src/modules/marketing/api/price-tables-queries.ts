// TanStack Query hooks for a price table (ADR-013). A save re-reads the `contracts` subtree, since the
// table's own document moves with it.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type MarketingPriceTableDto,
  type RebaseMarketingPriceTable,
  type SaveMarketingPriceTable,
} from '@ecms/contracts';
import { useRecordWrite } from '../../../shared/lib/record-write';
import { AGREEMENT_REREADS, AGREEMENT_SUBTREES } from './agreements-queries';
import { priceTableKey } from './marketing-keys';
import * as api from './price-tables-api';

export const usePriceTable = (id: string) =>
  useQuery({
    queryKey: priceTableKey(id),
    queryFn: () => api.getPriceTable(id),
    enabled: id !== '',
    retry: false,
  });

/** The table as it is now, after a save refused because it moved. */
export const useRereadPriceTable = (): ((id: string) => Promise<MarketingPriceTableDto>) => {
  const qc = useQueryClient();
  return (id) =>
    qc.fetchQuery({
      queryKey: priceTableKey(id),
      queryFn: () => api.getPriceTable(id),
      staleTime: 0,
    });
};

const usePriceTableWrite = <TInput>(write: (input: TInput) => Promise<MarketingPriceTableDto>) => {
  const qc = useQueryClient();
  return useRecordWrite(
    async (input: TInput) => {
      const table = await write(input);
      qc.setQueryData(priceTableKey(table.id), table);
      return table;
    },
    AGREEMENT_SUBTREES,
    AGREEMENT_REREADS,
  );
};

export const useSavePriceTable = () =>
  usePriceTableWrite(({ id, body }: { id: string; body: SaveMarketingPriceTable }) =>
    api.savePriceTable(id, body),
  );

export const useRebasePriceTable = () =>
  usePriceTableWrite(({ id, body }: { id: string; body: RebaseMarketingPriceTable }) =>
    api.rebasePriceTable(id, body),
  );
