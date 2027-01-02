// A purchase request's status pill (P2 plan §9.5): the shared `StatusBadge` in the tone of each
// status (`PURCHASE_REQUEST_STATUS_TONE`), worded from the contracts' vocabulary — one wrapper per
// status enum, as the project writes its status pills. The register and the record draw it, and so do a
// material request's, whose statuses are the same (P6.W1a).
import { type AdministrationPurchaseRequestStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { StatusBadge } from '../../../shared/ui/Badge';
import { PURCHASE_REQUEST_STATUS_TONE } from '../lib/purchase-request-view';

export const PurchaseRequestStatusBadge = ({
  status,
}: {
  status: AdministrationPurchaseRequestStatus;
}): JSX.Element => {
  const t = useT();
  return (
    <StatusBadge
      tone={PURCHASE_REQUEST_STATUS_TONE[status]}
      label={t(`administration.purchaseRequests.status.${status}`)}
    />
  );
};
