// The prices of an annex copied again from the contract's latest table on its first day, raised when a
// raise is typed (design §5.7, §7.1). What the table holds now goes, and the dialog says so. A renewal's
// raise is filled in from its contract, as when the renewal was made, for the person to change.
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
import { INCREASE_MAX, basisPointsOf, percentText } from '../lib/agreement-view';

const P = 'marketing.prices.rebase';

const NOTHING_REQUIRED: [] = [];

export const RebaseDialog = ({
  open,
  onClose,
  table,
  raiseOf,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  table: Pick<MarketingPriceTableDto, 'id' | 'version'>;
  /** The raise to start from, in hundredths of a percent; null for none. */
  raiseOf: number | null;
  /** The copy is in place: what was typed over the table before it is gone. */
  onDone: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // Null until somebody types: the raise may still be on its way as the dialog opens.
  const [typed, setTyped] = useState<string | null>(null);
  const increase = typed ?? (raiseOf === null ? '' : percentText(raiseOf));
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setTyped(null);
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
          rule="decimal"
          dir="ltr"
          className="sm:max-w-xs"
          value={increase}
          onChange={(e) => setTyped(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
};
