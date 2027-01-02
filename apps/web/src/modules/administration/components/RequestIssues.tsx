// The stock issues of a material request, «أذون الصرف», on its record (P6 plan §6.6, §9.4; P6.W3a): each
// draft and posted one in the server's order, the oldest first, with its status, its day and who takes the
// goods, and under each what it gives of the request's lines and what came back of it. Written after an
// order's receipts (`OrderReceipts.tsx`); the record holds the read, and draws the card once the request says
// what was issued of it.
//
// AN ISSUE OUT OF THE READER'S REACH IS SAID AND NOT OPENED: whoever reads a request is owed what became of
// it, and a department that asked reads no issues of its store. It has no id, and a draft no number either.
//
// A READ THAT IS REFUSED SHOWS NOTHING IT HELD, and one that failed over a list it held says so under the
// rows, with a retry of its own: the page's alert speaks of the request.
import { Link } from 'react-router-dom';
import {
  type AdministrationMaterialRequestLineDto,
  type AdministrationRequestStockIssueDto,
  type Locale,
} from '@ecms/contracts';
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
import { PostingStatusBadge } from './PostingStatusBadge';

const P = 'administration.materialRequests.issues';
/** A draft is named as a goods receipt's is: by whoever wrote it, and the day. */
const DRAFT = 'administration.goodsReceipts.receivable';

/** The read of the list, as the record holds it for its own retry and this card alike. */
export interface RequestIssuesRead {
  data: readonly AdministrationRequestStockIssueDto[] | undefined;
  error: unknown;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

type RequestLines = readonly Pick<
  AdministrationMaterialRequestLineDto,
  'itemName' | 'lineId' | 'unitName'
>[];

/** One issue: named by its number, or, while it is a draft, by whoever wrote it and the day. */
const IssueRow = ({
  issue,
  requestLines,
}: {
  issue: AdministrationRequestStockIssueDto;
  requestLines: RequestLines;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { opens, id, number, status, writtenBy, recipientName, lines } = issue;
  const day = formatYmd(issue.day, locale);
  const writer = writerOf(writtenBy);
  const named =
    number !== null ? (
      <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
        {number}
      </span>
    ) : writer === null ? (
      t(`${DRAFT}.draftOf`, { day })
    ) : (
      t(`${DRAFT}.draftBy`, { name: writer, day })
    );
  return (
    <li className="py-3 text-sm" data-request-issue="">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {opens && id !== null ? (
          <Link
            to={`/administration/stock-issues/${id}`}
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
        <span>
          {t('administration.stockIssues.fields.recipient')}:{' '}
          <span dir="auto">{recipientName}</span>
        </span>
      </div>
      <ul className="mt-1.5 space-y-0.5 ps-4 text-xs text-slate-500 dark:text-slate-400">
        {lines.map(({ mrLineId, qty, returnedQty }) => {
          const line = requestLines.find(({ lineId }) => lineId === mrLineId);
          // The request's own line is held by the page; until a re-read brings one it lacks, no row is made up.
          if (line === undefined) return null;
          const unit = line.unitName === null ? '' : ` ${localized(line.unitName, locale)}`;
          return (
            <li key={mrLineId}>
              <span dir="auto">{localized(line.itemName, locale)}</span>:{' '}
              <span className="whitespace-nowrap tabular-nums">
                {formatNumber(qty, locale)}
                {unit}
              </span>
              {returnedQty > 0 && (
                <>
                  {' — '}
                  {t(`${P}.returned`, { qty: formatNumber(returnedQty, locale) })}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </li>
  );
};

export const RequestIssues = ({
  read,
  requestLines,
  className,
}: {
  read: RequestIssuesRead;
  /** The request's lines, whose items an issue's lines name. */
  requestLines: RequestLines;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, error, isFetching, refetch } = read;
  const issues = readRefused(error) ? undefined : data;
  return (
    <Card className={className}>
      <CardHeader
        title={t('administration.nav.stockIssues')}
        {...(issues === undefined || issues.length === 0
          ? {}
          : { description: formatNumber(issues.length, locale) })}
      />
      <CardBody>
        {issues === undefined ? (
          hasError(error) ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <LoadingState />
          )
        ) : issues.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.none`)}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {issues.map((issue, i) => (
              // One out of reach has no id, and a draft no number either; the server keeps their order.
              <IssueRow key={i} issue={issue} requestLines={requestLines} />
            ))}
          </ul>
        )}
        {issues !== undefined && hasError(error) && (
          <div className="mt-3 flex flex-wrap items-center gap-3" data-request-issues-unread="">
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
