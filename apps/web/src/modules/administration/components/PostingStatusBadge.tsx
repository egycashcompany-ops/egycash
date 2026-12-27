// The status pill of a stock document that is a draft, then posted or cancelled (P5 plan §9.4; P5.W2): an
// opening balance's, a goods receipt's (P5.W3a) and a supplier return's (P5.W4a). One enum, so one wrapper
// and one set of words. Its three statuses are among a stock adjustment's, whose tones they take.
import { type AdministrationPostingStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { StatusBadge } from '../../../shared/ui/Badge';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';

export const PostingStatusBadge = ({
  status,
}: {
  status: AdministrationPostingStatus;
}): JSX.Element => {
  const t = useT();
  return (
    <StatusBadge
      tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
      label={t(`administration.postingStatus.${status}`)}
    />
  );
};
