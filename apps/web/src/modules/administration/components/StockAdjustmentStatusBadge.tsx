// A stock adjustment's status pill (P5 plan §9.4): the shared `StatusBadge` in the tone of each status
// (`STOCK_ADJUSTMENT_STATUS_TONE`), worded from the contracts' vocabulary — one wrapper per status enum,
// as the project writes its status pills. The register and the record draw it.
import { type AdministrationStockAdjustmentStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { StatusBadge } from '../../../shared/ui/Badge';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';

export const StockAdjustmentStatusBadge = ({
  status,
}: {
  status: AdministrationStockAdjustmentStatus;
}): JSX.Element => {
  const t = useT();
  return (
    <StatusBadge
      tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
      label={t(`administration.stockAdjustments.status.${status}`)}
    />
  );
};
