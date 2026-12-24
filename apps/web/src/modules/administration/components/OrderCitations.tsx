// The purchase orders another document names (P4 plan §9.4): on a purchase request, the orders that
// buy for it; on an RFQ, those of its award. Each by its number and its status, never a price (OD-73
// A). One row per order, the newest first, as the API sent them; written after the RFQs' citations
// (`RfqCitations.tsx`).
//
// AN RFQ'S CARD IS ALSO WHERE AN ORDER IS WRITTEN FROM (P4.W2): under its orders stand the suppliers
// with something left to order, each with its button. A draft holds nothing, so its supplier keeps one;
// a supplier whose lines are all on orders has none.
//
// The API lists only the orders the reader may open, in any status, so each is a link, and a reader who
// may open none sees no card: an empty one would tell them that there are no orders.
import { type ReactNode } from 'react';
import {
  type AdministrationPurchaseOrderAwardOfferDto,
  type AdministrationPurchaseOrderRefDto,
  type Locale,
} from '@ecms/contracts';
import { Link, useNavigate } from 'react-router-dom';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { formatNumber, localized } from '../../../shared/lib/format';
import { purchaseOrderUnnumberedKey, stillToOrder } from '../lib/purchase-order-view';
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

/** The award's suppliers with something left to order, each with the way to write its order. */
export const SuppliersToOrder = ({
  rfqId,
  offers,
}: {
  rfqId: string;
  offers: readonly AdministrationPurchaseOrderAwardOfferDto[];
}): JSX.Element | null => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const left = offers.filter(stillToOrder);
  if (left.length === 0) return null;
  const write = t('administration.purchaseOrders.acts.write');
  return (
    <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {t('administration.purchaseOrders.toOrder.title')}
      </p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {left.map(({ quotationId, supplier }) => {
          const name = localized(supplier.name, locale);
          return (
            <li
              key={quotationId}
              className="flex items-center gap-3 py-2"
              data-order-supplier={quotationId}
            >
              <div className="min-w-0 flex-1">
                {/* In its own direction, on a line that keeps the page's side. */}
                <p className="flex text-sm font-medium text-slate-800 dark:text-slate-100">
                  <span dir="auto" className="min-w-0 truncate" title={name}>
                    {name}
                  </span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span dir="ltr" className="whitespace-nowrap font-mono">
                    {supplier.code}
                  </span>
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="shrink-0"
                aria-label={`${write} — ${name}`}
                onClick={() =>
                  navigate(
                    `/administration/purchase-orders/new?rfqId=${rfqId}&quotationId=${quotationId}`,
                  )
                }
              >
                {write}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/** A record's card of the orders that name it, for a reader who may open an order. */
export const OrdersCard = ({
  orders,
  className,
  children,
}: {
  orders: readonly AdministrationPurchaseOrderRefDto[];
  className: string;
  /** What stands under the orders: on an RFQ, who may still be ordered from. */
  children?: ReactNode;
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
        {children}
      </CardBody>
    </Card>
  );
};
