// What is said in amber above a draft stock issue, each only while it is true (P6 plan §6.6, §9.4; P6.W3a):
// that nothing is issued on its request any more, and another draft of the same request. Written after the
// goods receipt's (`GoodsReceiptNotes.tsx`).
//
// THEY WARN, AND REFUSE NOTHING, so none holds a button: what the server holds says so itself. Both are of a
// draft: the server holds each back once the issue has ended, and the page draws them for a draft alone.
import { Link } from 'react-router-dom';
import { type AdministrationStockIssueDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatYmd } from '../lib/purchase-request-view';
import { writerOf } from './GoodsReceiptNotes';

const P = 'administration.stockIssues.notes';

const NOTE =
  'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200';

export const StockIssueNotes = ({
  issuable,
  otherDrafts,
  className = '',
}: Pick<AdministrationStockIssueDetailDto, 'issuable' | 'otherDrafts'> & {
  className?: string;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (issuable !== false && otherDrafts.length === 0) return null;
  return (
    <div className={`space-y-2 ${className}`}>
      {issuable === false && (
        <p role="note" data-issue-note="requestEnded" className={NOTE}>
          {t(`${P}.requestEnded`)}
        </p>
      )}
      {otherDrafts.map(({ id, writtenBy, day }) => {
        const name = writerOf(writtenBy);
        const on = { day: formatYmd(day, locale) };
        return (
          <p key={id} role="note" data-issue-note="otherDraft" className={NOTE}>
            {name === null ? t(`${P}.otherDraftOf`, on) : t(`${P}.otherDraft`, { name, ...on })}{' '}
            <Link to={`/administration/stock-issues/${id}`} className="font-medium underline">
              {t(`${P}.open`)}
            </Link>
          </p>
        );
      })}
    </div>
  );
};
