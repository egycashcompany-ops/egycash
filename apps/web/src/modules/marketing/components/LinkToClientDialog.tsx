// Link a waiting row to a client already in the register (marketing-module-design §5.2): the client is
// found by its code or its name (`ClientPicker`).
import { useEffect, useState } from 'react';
import {
  type Locale,
  type MarketingClientDto,
  type MarketingUnlinkedRowDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { Field } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAddClientLink, useMarketingClient } from '../api/clients-queries';
import { ClientPicker } from './ClientPicker';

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
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setPicked(null);
    setFailure(null);
  }, [open, row]);

  // The pick, by its newest answer: it is read by its id beside the search. A refusal for a moved
  // version reads it again, so the next Save carries the version it has.
  const read = useMarketingClient(picked?.id ?? '').data;
  const client: MarketingClientDto | null =
    picked !== null && read?.id === picked.id && read.version > picked.version ? read : picked;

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
        <ClientPicker picked={picked} onPick={setPicked} />
      </Field>
    </FormDialog>
  );
};
