// The goods receipts of a purchase order, «أذون الاستلام», on its record (P5 plan §9.4; P5.W5a): each draft
// and posted one in the server's order, the oldest first, with its store, its status and its day, and under
// each its returns. Written after an RFQ's quotations (`QuotationsCard.tsx`); the record holds the read, and
// draws the card once the order was sent.
//
// A RECEIPT OUT OF THE READER'S REACH IS SAID AND NOT OPENED: whoever reads an order is owed what became of
// it, and a row left out would read as nothing arrived. It has no id, and a draft no number either.
//
// A READ THAT IS REFUSED SHOWS NOTHING IT HELD, and one that failed over a list it held says so under the
// rows, with a retry of its own: the page's alert speaks of the order.
import { Link } from 'react-router-dom';
import { type AdministrationOrderGoodsReceiptDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { hasError } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatYmd } from '../lib/purchase-request-view';
import { readRefused } from '../lib/refusals';
import { writerOf } from './GoodsReceiptNotes';
import { GoodsReceiptReturns } from './GoodsReceiptReturns';
import { PostingStatusBadge } from './PostingStatusBadge';

const P = 'administration.purchaseOrders.receipts';
const G = 'administration.goodsReceipts';

/** The read of the list, as the record holds it for its own retry and this card alike. */
export interface OrderReceiptsRead {
  data: readonly AdministrationOrderGoodsReceiptDto[] | undefined;
  error: unknown;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

/** One receipt: named by its number, or, while it is a draft, by whoever wrote it and the day. */
const ReceiptRow = ({ receipt }: { receipt: AdministrationOrderGoodsReceiptDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { opens, id, number, status, warehouse, writtenBy, returns } = receipt;
  const day = formatYmd(receipt.day, locale);
  const writer = writerOf(writtenBy);
  const named =
    number !== null ? (
      <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
        {number}
      </span>
    ) : writer === null ? (
      t(`${G}.receivable.draftOf`, { day })
    ) : (
      t(`${G}.receivable.draftBy`, { name: writer, day })
    );
  return (
    <li className="py-3 text-sm" data-order-receipt="">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {opens && id !== null ? (
          <Link
            to={`/administration/goods-receipts/${id}`}
            className="text-brand-700 hover:underline dark:text-brand-300"
          >
            {named}
          </Link>
        ) : (
          <span>{named}</span>
        )}
        {/* A draft's own words say that it is one, and its day. */}
        {number !== null && (
          <>
            <PostingStatusBadge status={status} />
            <span className="whitespace-nowrap">{day}</span>
          </>
        )}
        {/* Two stores may share a name, so the code stands beside it. */}
        <span>
          {localized(warehouse.name, locale)}{' '}
          <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
            {warehouse.code}
          </span>
        </span>
      </div>
      {returns.length > 0 && (
        <div className="mt-3 ps-4">
          <GoodsReceiptReturns returns={returns} />
        </div>
      )}
    </li>
  );
};

export const OrderReceipts = ({
  read,
  className,
}: {
  read: OrderReceiptsRead;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, error, isFetching, refetch } = read;
  const receipts = readRefused(error) ? undefined : data;
  return (
    <Card className={className}>
      <CardHeader
        title={t('administration.nav.goodsReceipts')}
        {...(receipts === undefined || receipts.length === 0
          ? {}
          : { description: formatNumber(receipts.length, locale) })}
      />
      <CardBody>
        {receipts === undefined ? (
          hasError(error) ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <LoadingState />
          )
        ) : receipts.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.none`)}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {receipts.map((receipt, i) => (
              // One out of reach has no id, and a draft no number either; the server keeps their order.
              <ReceiptRow key={i} receipt={receipt} />
            ))}
          </ul>
        )}
        {receipts !== undefined && hasError(error) && (
          <div className="mt-3 flex flex-wrap items-center gap-3" data-order-receipts-unread="">
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {t(`${P}.behind`)}
            </p>
            <Button
              size="sm"
              variant="secondary"
              loading={isFetching}
              onClick={() => void refetch()}
            >
              {t('common.retry')}
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
};
