// The purchase orders another document names (P4 plan §9.4): on a purchase request, the orders that
// buy for it; on an RFQ, those of its award. Each by its number and its status, never a price (OD-73
// A). One row per order, the newest first, as the API sent them; written after the RFQs' citations
// (`RfqCitations.tsx`).
//
// The API lists only the orders the reader may open, in any status, so each is a link, and a reader who
// may open none sees no card: an empty one would tell them that there are no orders.
import { type AdministrationPurchaseOrderRefDto, type Locale } from '@ecms/contracts';
import { Link } from 'react-router-dom';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { formatNumber } from '../../../shared/lib/format';
import { purchaseOrderUnnumberedKey } from '../lib/purchase-order-view';
import { PurchaseOrderStatusBadge } from './PurchaseOrderStatusBadge';

const P = 'administration.purchaseOrders.citations';

const LINK = 'text-brand-700 hover:underline dark:text-brand-300';

export const OrderCitations = ({
  orders,
}: {
  orders: readonly AdministrationPurchaseOrderRefDto[];
}): JSX.Element => {
  const t = useT();
  return (
    <div className="flex flex-col gap-1">
      {orders.map(({ id, number, status }) => (
        <div key={id} className="flex flex-wrap items-center gap-1.5" data-order-citation={id}>
          <Link to={`/administration/purchase-orders/${id}`} className={LINK}>
            {number === null ? (
              <span className="whitespace-nowrap">{t(purchaseOrderUnnumberedKey(status))}</span>
            ) : (
              <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
                {number}
              </span>
            )}
          </Link>
          {/* A draft that took no number is named «مسودة» already. */}
          {!(number === null && status === 'draft') && <PurchaseOrderStatusBadge status={status} />}
        </div>
      ))}
    </div>
  );
};

/** A record's card of the orders that name it, for a reader who may open an order. */
export const OrdersCard = ({
  orders,
  className,
}: {
  orders: readonly AdministrationPurchaseOrderRefDto[];
  className: string;
}): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // An order's record opens under either key, as its route does.
  if (!can('administrationPurchaseOrder.view') && !can('administrationPurchaseOrder.approve')) {
    return null;
  }
  return (
    <Card className={className}>
      <CardHeader
        title={t(`${P}.title`)}
        {...(orders.length === 0 ? {} : { description: formatNumber(orders.length, locale) })}
      />
      <CardBody className="text-sm">
        {orders.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.none`)}</p>
        ) : (
          <OrderCitations orders={orders} />
        )}
      </CardBody>
    </Card>
  );
};
