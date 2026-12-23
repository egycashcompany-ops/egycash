// An RFQ's status pill (P3 plan §9.4): the shared `StatusBadge` in the tone of each status
// (`RFQ_STATUS_TONE`), worded from the contracts' vocabulary — one wrapper per status enum, as the
// project writes its status pills. The register, the record and the queue's citations draw it.
import { type AdministrationRfqStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { StatusBadge } from '../../../shared/ui/Badge';
import { RFQ_STATUS_TONE } from '../lib/rfq-view';

export const RfqStatusBadge = ({ status }: { status: AdministrationRfqStatus }): JSX.Element => {
  const t = useT();
  return (
    <StatusBadge tone={RFQ_STATUS_TONE[status]} label={t(`administration.rfqs.status.${status}`)} />
  );
};
