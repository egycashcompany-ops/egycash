// The chip of the one stock issue a link asked the stock returns' register about (P6 plan §9.4; P6.W4a),
// after the request's (`RequestChip.tsx`).
//
// It names the issue by a row of the list. With no row the issue's own record is asked, by whoever may open
// one; anybody else is told only that an issue was asked about.
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useStockIssue } from '../api/stock-issues-queries';
import { LinkChip } from './LinkChip';

const P = 'administration.stockReturns.filters';

export const IssueChip = ({
  id,
  ofRow,
  noRow,
  onClear,
}: {
  /** The issue the address holds, '' for none. */
  id: string;
  /** Its number by a row of the list, where one says it. */
  ofRow: string | undefined;
  /** The list was read and holds no row. */
  noRow: boolean;
  onClear: () => void;
}): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const record = useStockIssue(noRow && can('administrationStockIssue.view') ? id : '');
  if (id === '') return null;
  const number = ofRow ?? record.data?.number;
  return (
    <LinkChip
      of="issue"
      {...(number == null ? { label: t(`${P}.issue`) } : { label: t(`${P}.issueIs`), number })}
      clearLabel={t(`${P}.clearIssue`)}
      onClear={onClear}
    />
  );
};
