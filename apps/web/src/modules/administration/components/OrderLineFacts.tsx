// What a dialog that cuts a purchase order says of a line (P5.W5b): the item, and under it what was
// ordered, what came, what was cancelled and what is still to come, then the store it is delivered to. The
// cancel of a part (`CancelRemainderDialog.tsx`) and the short-close (`ClosePurchaseOrderDialog.tsx`) write
// one row, so that a figure is not said two ways. No price: neither act changes one.
import { type ReactNode } from 'react';
import { type AdministrationPurchaseOrderDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { orderLineLeft } from '../lib/remainder-form';

const P = 'administration.purchaseOrders';

type OrderLine = AdministrationPurchaseOrderDetailDto['lines'][number];

/** A line's figures, each worded: one that is nothing is not said, but for what is to come. */
export const orderLineFacts = (
  line: OrderLine,
  locale: Locale,
  t: ReturnType<typeof useT>,
): string[] => {
  const quantity = (qty: number): string => formatNumber(qty, locale);
  return [
    `${t(`${P}.lines.qty`)}: ${quantity(line.qty)}`,
    ...(line.unitName === null
      ? []
      : [`${t(`${P}.lines.unit`)}: ${localized(line.unitName, locale)}`]),
    ...(line.receivedQty === 0
      ? []
      : [t(`${P}.lines.received`, { qty: quantity(line.receivedQty) })]),
    ...(line.cancelledQty === 0
      ? []
      : [t(`${P}.lines.cancelled`, { qty: quantity(line.cancelledQty) })]),
    t('administration.goodsReceipts.lines.toComeIs', { qty: quantity(orderLineLeft(line)) }),
  ];
};

/** The store a line is delivered to, with its code and its branch; a draft may not have said it. */
export const OrderLineStore = ({
  line: { deliveryWarehouse: store },
}: {
  line: Pick<OrderLine, 'deliveryWarehouse'>;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (store === null) return null;
  return (
    <span>
      {`${t(`${P}.lines.warehouse`)}: ${localized(store.name, locale)}`}{' '}
      <span dir="ltr" className="whitespace-nowrap font-mono">
        {store.code}
      </span>
      {store.branchName !== null && <> — {localized(store.branchName, locale)}</>}
    </span>
  );
};

/** The item and its code over its facts, as the row of either document's line draws them. */
export const LineFacts = ({
  itemName,
  itemCode,
  facts,
  store,
}: {
  itemName: string;
  itemCode: string;
  facts: readonly string[];
  store?: ReactNode;
}): JSX.Element => (
  <div className="min-w-0 flex-1 text-sm">
    <p className="text-slate-800 dark:text-slate-100">
      {itemName}{' '}
      <span
        className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
        dir="ltr"
      >
        {itemCode}
      </span>
    </p>
    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
      {facts.map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
      {store}
    </p>
  </div>
);
