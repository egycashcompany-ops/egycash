// A purchase order's status pill (P4 plan §9.4): the shared `StatusBadge` in the tone of each status
// (`PURCHASE_ORDER_STATUS_TONE`), worded from the contracts' vocabulary — one wrapper per status enum,
// as the project writes its status pills. The register, the record and every list that names an order
// draw it.
import { type AdministrationPurchaseOrderStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { StatusBadge } from '../../../shared/ui/Badge';
import { PURCHASE_ORDER_STATUS_TONE } from '../lib/purchase-order-view';

export const PurchaseOrderStatusBadge = ({
  status,
}: {
  status: AdministrationPurchaseOrderStatus;
}): JSX.Element => {
  const t = useT();
  return (
    <StatusBadge
      tone={PURCHASE_ORDER_STATUS_TONE[status]}
      label={t(`administration.purchaseOrders.status.${status}`)}
    />
  );
};
