// The chip of the one purchase order a link asked a list of deliveries about (P5 plan §9.4; P5.W3a): the
// goods receipts' register draws it, and so does what is still to come.
//
// It names the order by a row of the list. With no row the order's own record is asked, by whoever may open
// one: a keeper may not, so an emptied link tells them only that an order was asked about.
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { usePurchaseOrder } from '../api/purchase-orders-queries';
import { LinkChip } from './LinkChip';

const P = 'administration.goodsReceipts.filters';

export const OrderChip = ({
  id,
  ofRow,
  noRow,
  onClear,
}: {
  /** The order the address holds, '' for none. */
  id: string;
  /** Its number by a row of the list, where one says it. */
  ofRow: string | undefined;
  /** The list was read and holds no row. */
  noRow: boolean;
  onClear: () => void;
}): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const mayOpen =
    can('administrationPurchaseOrder.view') || can('administrationPurchaseOrder.approve');
  const record = usePurchaseOrder(noRow && mayOpen ? id : '');
  if (id === '') return null;
  const number = ofRow ?? record.data?.number;
  return (
    <LinkChip
      of="order"
      {...(number == null ? { label: t(`${P}.order`) } : { label: t(`${P}.orderIs`), number })}
      clearLabel={t(`${P}.clearOrder`)}
      onClear={onClear}
    />
  );
};
