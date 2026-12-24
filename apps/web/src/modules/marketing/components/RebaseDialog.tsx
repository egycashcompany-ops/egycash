// The prices of an annex copied again from the contract's latest table on its first day, raised when a
// raise is typed (design §5.7, §7.1). What the table holds now goes, and the dialog says so.
import { useEffect, useState } from 'react';
import { type Locale, type MarketingPriceTableDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { Field, Input } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useRebasePriceTable } from '../api/price-tables-queries';
import { INCREASE_MAX, basisPointsOf } from '../lib/agreement-view';

const P = 'marketing.prices.rebase';

const NOTHING_REQUIRED: [] = [];

export const RebaseDialog = ({
  open,
  onClose,
  table,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  table: Pick<MarketingPriceTableDto, 'id' | 'version'>;
  /** The copy is in place: what was typed over the table before it is gone. */
  onDone: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [increase, setIncrease] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setIncrease('');
    setFailure(null);
  }, [open]);
  const rebase = useRebasePriceTable();
  const required = useRequiredFields(NOTHING_REQUIRED, open);
  const raise = basisPointsOf(increase, INCREASE_MAX);
  const wrong = Number.isNaN(raise);
  const save = async (): Promise<void> => {
    if (wrong) return;
    setFailure(null);
    try {
      await rebase.mutateAsync({
        id: table.id,
        body: { increaseBasisPoints: raise, version: table.version },
      });
      toast.success(t(`${P}.done`));
      onDone();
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
      title={t(`${P}.title`)}
      required={required}
      onSave={save}
      busy={rebase.isPending}
      error={failure === null ? null : errorMessage(failure, locale)}
      saveLabel={t(`${P}.action`)}
      saveVariant="danger"
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.body`)}</p>
      <Field
        label={t(`${P}.increase`)}
        hint={t(`${P}.increaseHint`)}
        error={wrong ? t('marketing.contracts.errors.increase') : undefined}
      >
        <Input
          inputMode="decimal"
          dir="ltr"
          className="sm:max-w-xs"
          value={increase}
          onChange={(e) => setIncrease(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
};
