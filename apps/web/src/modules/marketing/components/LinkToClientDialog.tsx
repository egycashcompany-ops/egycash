// Link a waiting row to a client already in the register (marketing-module-design §5.2): the client is
// found by its code or its name, on the server, so the browser never holds a growing list to filter.
import { useEffect, useMemo, useState } from 'react';
import {
  type Locale,
  type MarketingClientDto,
  type MarketingUnlinkedRowDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { useSettled } from '../../../shared/lib/useSettled';
import { Combobox } from '../../../shared/ui/Combobox';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { Field } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAddClientLink, useClientSearch, useMarketingClient } from '../api/clients-queries';

/** A search is asked once the typing rests. */
const SEARCH_WAIT_MS = 300;

export const LinkToClientDialog = ({
  row,
  onClose,
}: {
  /** The waiting row; null while the dialog is closed. */
  row: MarketingUnlinkedRowDto | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const open = row !== null;
  const [picked, setPicked] = useState<MarketingClientDto | null>(null);
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setPicked(null);
    setTyped('');
    setFailure(null);
  }, [open, row]);

  const search = useSettled(typed, SEARCH_WAIT_MS);
  const results = useClientSearch(search, open);
  const found = results.data?.items ?? [];
  // The pick, by its newest answer: it is read by its id beside the search, which may no longer hold
  // it. A refusal for a moved version reads both again, so the next Save carries the version it has.
  const read = useMarketingClient(picked?.id ?? '');
  const client = [read.data, ...found].reduce<MarketingClientDto | null>(
    (newest, item) =>
      item !== undefined && item.id === newest?.id && item.version > newest.version ? item : newest,
    picked,
  );
  const labels = useMemo(
    () =>
      new Map(
        [...found, ...(picked === null ? [] : [picked])].map((item) => [
          item.id,
          `${localized(item.name, locale)} — ${item.code}`,
        ]),
      ),
    [found, picked, locale],
  );

  const add = useAddClientLink();
  const required = useRequiredFields(
    [{ key: 'client', label: t('marketing.linking.client'), ok: client !== null }],
    open,
  );
  const save = async (): Promise<void> => {
    if (row === null || client === null) return;
    setFailure(null);
    try {
      await add.mutateAsync({
        id: client.id,
        body: { source: row.source, sourceId: row.sourceId, version: client.version },
      });
      toast.success(t('marketing.linking.linked'));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };

  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      tall
      title={t('marketing.linking.toOther')}
      {...(row === null
        ? {}
        : {
            description: `${localized(row.name, locale)} — ${t(`marketing.sources.${row.source}`)}`,
          })}
      required={required}
      onSave={save}
      saveLabel={t('marketing.linking.link')}
      busy={add.isPending}
      error={failure === null ? null : errorMessage(failure, locale)}
    >
      <Field
        label={t('marketing.linking.client')}
        hint={t('marketing.linking.clientHint')}
        required
        missing={required.isMissing('client')}
      >
        <Combobox
          value={picked?.id ?? ''}
          options={found.map((item) => item.id)}
          optionLabel={(id) => labels.get(id) ?? ''}
          onSearch={setTyped}
          onChange={(id) => setPicked(found.find((item) => item.id === id) ?? null)}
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
      </Field>
    </FormDialog>
  );
};
