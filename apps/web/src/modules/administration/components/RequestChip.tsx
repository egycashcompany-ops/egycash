// The chip of the one material request a link asked the stock issues' register about (P6 plan §9.4; P6.W3a),
// after the order's (`OrderChip.tsx`).
//
// It names the request by a row of the list. With no row the request's own record is asked, by whoever may
// open one; anybody else is told only that a request was asked about.
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useMaterialRequest } from '../api/material-requests-queries';
import { LinkChip } from './LinkChip';

const P = 'administration.stockIssues.filters';

export const RequestChip = ({
  id,
  ofRow,
  noRow,
  onClear,
}: {
  /** The request the address holds, '' for none. */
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
    can('administrationMaterialRequest.view') || can('administrationMaterialRequest.approve');
  const record = useMaterialRequest(noRow && mayOpen ? id : '');
  if (id === '') return null;
  const number = ofRow ?? record.data?.number;
  return (
    <LinkChip
      of="request"
      {...(number == null ? { label: t(`${P}.request`) } : { label: t(`${P}.requestIs`), number })}
      clearLabel={t(`${P}.clearRequest`)}
      onClear={onClear}
    />
  );
};
