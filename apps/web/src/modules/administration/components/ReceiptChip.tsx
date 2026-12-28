// The chip of the one goods receipt a link asked the supplier returns' register about (P5 plan §9.4;
// P5.W4a), after the order's (`OrderChip.tsx`).
//
// It names the receipt by a row of the list. With no row the receipt's own record is asked, by whoever may
// open one; anybody else is told only that a receipt was asked about.
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useGoodsReceipt } from '../api/goods-receipts-queries';
import { LinkChip } from './LinkChip';

const P = 'administration.supplierReturns.filters';

export const ReceiptChip = ({
  id,
  ofRow,
  noRow,
  onClear,
}: {
  /** The receipt the address holds, '' for none. */
  id: string;
  /** Its number by a row of the list, where one says it. */
  ofRow: string | undefined;
  /** The list was read and holds no row. */
  noRow: boolean;
  onClear: () => void;
}): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const record = useGoodsReceipt(noRow && can('administrationGoodsReceipt.view') ? id : '');
  if (id === '') return null;
  const number = ofRow ?? record.data?.number;
  return (
    <LinkChip
      of="receipt"
      {...(number == null ? { label: t(`${P}.receipt`) } : { label: t(`${P}.receiptIs`), number })}
      clearLabel={t(`${P}.clearReceipt`)}
      onClear={onClear}
    />
  );
};
