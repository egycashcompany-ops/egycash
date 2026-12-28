// Choose a client in use, by its code or its name. The search is the server's, so the browser never holds
// a growing list to filter: a waiting row is linked with it, and a contract is made for one.
import { useMemo, useState } from 'react';
import { type Locale, type MarketingClientDto, type MarketingClientRefDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { useSettled } from '../../../shared/lib/useSettled';
import { Combobox } from '../../../shared/ui/Combobox';
import { useClientSearch } from '../api/clients-queries';

/** A search is asked once the typing rests. */
const SEARCH_WAIT_MS = 300;

export const ClientPicker = ({
  picked,
  onPick,
}: {
  picked: MarketingClientRefDto | null;
  onPick: (client: MarketingClientDto | null) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [typed, setTyped] = useState('');
  const results = useClientSearch(useSettled(typed, SEARCH_WAIT_MS), true);
  const found = results.data?.items ?? [];
  const labels = useMemo(
    () =>
      new Map(
        [...found, ...(picked === null ? [] : [picked])].map((client) => [
          client.id,
          `${localized(client.name, locale)} — ${client.code}`,
        ]),
      ),
    [found, picked, locale],
  );
  return (
    <Combobox
      value={picked?.id ?? ''}
      options={found.map((client) => client.id)}
      optionLabel={(id) => labels.get(id) ?? ''}
      onSearch={setTyped}
      onChange={(id) => onPick(found.find((client) => client.id === id) ?? null)}
      placeholder={t('marketing.clients.searchPlaceholder')}
      emptyText={t(
        results.isFetching
          ? 'common.loading'
          : results.isError
            ? 'common.error.title'
            : 'marketing.linking.noClient',
      )}
      error={results.isError}
      clearLabel={t('common.clear')}
      ariaLabel={t('marketing.linking.client')}
      testId="marketing-client"
    />
  );
};
