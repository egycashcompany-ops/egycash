// The posted returns of a stock issue, the oldest first, on the issue's own record (P6 plan §6.6, §9.4;
// P6.W4a): what came back, when, and whether some of it was damaged. Written after the returns of a goods
// receipt (`GoodsReceiptReturns.tsx`).
//
// HOW MUCH OF EACH LINE CAME BACK stands beside the line itself, and is not said again here.
//
// A return's number opens its record for whoever may open one, by the server's word (`opens`), and is text
// for anybody else.
import { Link } from 'react-router-dom';
import { type AdministrationStockIssueReturnDto, type Locale } from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { formatYmd } from '../lib/purchase-request-view';
import { DamagedMark } from './DamagedMark';

export const IssueReturns = ({
  returns,
}: {
  returns: readonly AdministrationStockIssueReturnDto[];
}): JSX.Element | null => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (returns.length === 0) return null;
  return (
    <ol className="space-y-3">
      {returns.map(({ opens, id, number, day, hasDamaged }) => (
        <li
          key={number}
          className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm"
          data-issue-return={number}
        >
          {opens && id !== null ? (
            <Link
              to={`/administration/stock-returns/${id}`}
              className="whitespace-nowrap font-mono text-xs text-brand-700 hover:underline dark:text-brand-300"
              dir="ltr"
            >
              {number}
            </Link>
          ) : (
            <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
              {number}
            </span>
          )}
          <span className="whitespace-nowrap">{formatYmd(day, locale)}</span>
          {hasDamaged && <DamagedMark />}
        </li>
      ))}
    </ol>
  );
};
