// The RFQs that already cite one purchase-request line (P3 plan §7.7), beside it in the queue and
// in the editor's lines dialog: a hint, which blocks nothing — citing a line claims none of it. One
// row per RFQ in the order the API sent them, oldest first: its number, its status, and, once it is
// awarded, whether this very line was, and what became of its offer (P4.W1): the order that holds it,
// a draft order, or none yet. The API lists a line's live and awarded RFQs, so one without a number is
// a draft: it says «مسودة» once, with no pill repeating it.
//
// The API reads them outside the reader's own reach, so a link may open the record's 404; a reader
// without the RFQ read, or a place that must not be left (`linked` false), sees the number alone. The
// order is named by its number alone, and by none to a reader who may not open it.
import { type AdministrationPurchaseRequestLineRfqDto } from '@ecms/contracts';
import { Link } from 'react-router-dom';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { rfqUnnumberedKey } from '../lib/rfq-view';
import { RfqStatusBadge } from './RfqStatusBadge';

const LINK = 'text-brand-700 hover:underline dark:text-brand-300';
const ORDER = 'administration.purchaseRequests.sourcing.order';

export const RfqCitations = ({
  rfqs,
  linked = false,
}: {
  rfqs: readonly AdministrationPurchaseRequestLineRfqDto[];
  linked?: boolean;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const mayOpen = linked && can('administrationRfq.view');
  return (
    <div className="flex flex-col gap-1">
      {rfqs.map((rfq) => {
        const name =
          rfq.number === null ? (
            <span className="whitespace-nowrap">{t(rfqUnnumberedKey(rfq.status))}</span>
          ) : (
            <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
              {rfq.number}
            </span>
          );
        return (
          <div
            key={rfq.rfqId}
            className="flex flex-wrap items-center gap-1.5"
            data-rfq-citation={rfq.rfqId}
          >
            {mayOpen ? (
              <Link to={`/administration/rfqs/${rfq.rfqId}`} className={LINK}>
                {name}
              </Link>
            ) : (
              name
            )}
            {rfq.number !== null && <RfqStatusBadge status={rfq.status} />}
            {rfq.status === 'awarded' && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t(
                  rfq.awarded
                    ? 'administration.purchaseRequests.sourcing.lineAwarded'
                    : 'administration.purchaseRequests.sourcing.lineNotAwarded',
                )}
                {rfq.order !== null && (
                  <>
                    {' · '}
                    <span data-line-order={rfq.order.state}>
                      {rfq.order.number === null ? (
                        t(`${ORDER}.${rfq.order.state}`)
                      ) : (
                        <>
                          {t(`${ORDER}.orderedBy`)}{' '}
                          <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
                            {rfq.order.number}
                          </span>
                        </>
                      )}
                    </span>
                  </>
                )}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};
