// The print of a purchase order that was printed before (P4 plan §8.3, §9.4), a dialog on its record: how
// many papers of record there are and when the last one was, said before one more is counted. The first
// print and a preview ask nothing. The paper itself says nothing of this, but for its copy's number.
//
// THE CONFIRM IS THE CLICK THE TAB OPENS IN, so the dialog closes and prints at once, with nothing awaited
// between. What becomes of the print is said by the page, which has the tab.
import { type AdministrationPurchaseOrderDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatBusinessDateTime, formatNumber } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { Fact } from './DocumentFacts';

const P = 'administration.purchaseOrders';

export const PrintOrderDialog = ({
  open,
  onClose,
  order,
  onPrint,
}: {
  open: boolean;
  onClose: () => void;
  order: Pick<AdministrationPurchaseOrderDetailDto, 'lastPrintedAt' | 'printCount'>;
  /** Opens the tab, so it has to run within the click. */
  onPrint: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const required = useRequiredFields([], open);
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(`${P}.acts.print`)}
      required={required}
      onSave={() => {
        onClose();
        onPrint();
      }}
      busy={false}
      error={null}
      saveLabel={t('common.print')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.print.body`)}</p>
      <dl className="grid gap-x-6 sm:grid-cols-2" data-order-prints="">
        <Fact label={t(`${P}.fields.printCount`)} value={formatNumber(order.printCount, locale)} />
        <Fact
          label={t(`${P}.fields.lastPrintedAt`)}
          value={formatBusinessDateTime(order.lastPrintedAt, locale)}
        />
      </dl>
    </AdministrationDialogFrame>
  );
};
