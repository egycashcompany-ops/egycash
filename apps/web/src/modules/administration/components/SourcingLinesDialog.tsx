// Lines from the purchase requests, picked for the RFQ being edited (P3 plan §9.4): what awaits
// sourcing in the reader's reach, one card per request, oldest approval first, as the queue page
// lists it. Confirming hands the picked lines to the editor and closes; nothing is saved until the
// editor's own «حفظ».
//
// THE TICKS ARE KEPT ACROSS PAGES, as the picked rows and not their ids: another page's row is no
// longer held by the read. How many there are is said above the list, with a way to clear them, so
// one ticked on another page is never added unseen. A page opens at its top, where the count is: the
// buttons that change it stand below up to twenty-five requests.
//
// A LINE THE FORM ALREADY CITES is ticked, disabled and marked, judged on the form and not on the
// stored RFQ: one removed there and not yet saved may be picked again. For the same reason this RFQ
// is left out of the RFQs shown beside a line, and those are plain text: a link here would leave
// the editor, and what was typed in it.
import { useEffect, useRef, useState } from 'react';
import {
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestSourceableLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Pagination } from '../../../shared/ui/Pagination';
import { Checkbox } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { usePurchaseRequestsAwaitingSourcing } from '../api/purchase-requests-queries';
import { formatYmd } from '../lib/purchase-request-view';
import { citesLine, sourceCount, type QueuePick, type RfqLineForm } from '../lib/rfq-form';
import { tooManySources } from '../lib/rfq-view';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { RfqCitations } from './RfqCitations';

const P = 'administration.rfqs';
const PAGE_SIZE = 25;

const isPick = (pick: QueuePick, requestId: string, lineId: string): boolean =>
  pick.request.id === requestId && pick.line.lineId === lineId;

/** The picks with one line's tick turned: taken off when it is there, added last when it is not. */
export const togglePick = (picks: readonly QueuePick[], pick: QueuePick): QueuePick[] =>
  picks.some((one) => isPick(one, pick.request.id, pick.line.lineId))
    ? picks.filter((one) => !isPick(one, pick.request.id, pick.line.lineId))
    : [...picks, pick];

/** One request's lines still to buy, each with its tick. */
export const SourcingRequestCard = ({
  request,
  rfqId,
  lines,
  picks,
  onToggle,
}: {
  request: AdministrationPurchaseRequestAwaitingSourcingDto;
  /** The RFQ being edited, left out of the RFQs shown beside a line. */
  rfqId: string;
  /** The editor's lines as they stand: what they cite is already here. */
  lines: readonly RfqLineForm[];
  picks: readonly QueuePick[];
  onToggle: (pick: QueuePick) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const detailsOf = (
    line: AdministrationPurchaseRequestSourceableLineDto,
    here: boolean,
  ): JSX.Element => {
    const elsewhere = line.rfqs.filter((rfq) => rfq.rfqId !== rfqId);
    return (
      <div className="space-y-1 ps-6 text-xs text-slate-500 dark:text-slate-400">
        {here && <Badge size="sm">{t(`${P}.picking.alreadyHere`)}</Badge>}
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span dir="ltr" className="whitespace-nowrap font-mono">
            {line.itemCode}
          </span>
          <span>
            {t(`${P}.editor.stillToBuy`, {
              qty: formatNumber(line.sourceableQty, locale),
              unit: line.unitName === null ? '' : localized(line.unitName, locale),
            }).trim()}
          </span>
        </p>
        {line.notes !== null && (
          <p>
            <span dir="auto">{line.notes}</span>
          </p>
        )}
        {elsewhere.length > 0 && <RfqCitations rfqs={elsewhere} />}
      </div>
    );
  };
  return (
    <li
      data-sourcing-request={request.id}
      className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
    >
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
        <span dir="ltr" className="whitespace-nowrap font-mono font-semibold">
          {request.number}
        </span>
        {request.departmentName !== null && (
          <span>{localized(request.departmentName, locale)}</span>
        )}
        <span>{localized(request.branchName, locale)}</span>
        {request.neededBy !== null && (
          <span className="whitespace-nowrap">
            {t('administration.purchaseRequests.columns.neededBy')}:{' '}
            {formatYmd(request.neededBy, locale)}
          </span>
        )}
      </p>
      <ul className="space-y-3">
        {request.lines.map((line) => {
          const here = citesLine(lines, request.id, line.lineId);
          const name = localized(line.itemName, locale);
          return (
            <li key={line.lineId} data-sourcing-line={line.lineId} className="space-y-1">
              <Checkbox
                label={name}
                // A long name wraps beside its tick, which keeps its size.
                className="[&_input]:shrink-0"
                // Two requests may ask for one item: the request's number tells the ticks apart.
                aria-label={`${name} — ${request.number ?? ''}`}
                checked={here || picks.some((pick) => isPick(pick, request.id, line.lineId))}
                disabled={here}
                onChange={() => onToggle({ request, line })}
              />
              {detailsOf(line, here)}
            </li>
          );
        })}
      </ul>
    </li>
  );
};

export const SourcingLinesDialog = ({
  open,
  onClose,
  rfqId,
  lines,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  rfqId: string;
  lines: readonly RfqLineForm[];
  /** The lines picked, in the order they were ticked. */
  onAdd: (picks: readonly QueuePick[]) => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [page, setPage] = useState(1);
  const [picks, setPicks] = useState<QueuePick[]>([]);
  const topRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    setPage(1);
    setPicks([]);
  }, [open]);
  const queue = usePurchaseRequestsAwaitingSourcing(
    { page, pageSize: PAGE_SIZE },
    open && can('administrationPurchaseRequest.view'),
  );
  const requests = queue.data?.items ?? [];
  // The last request of the last page, once nothing of it is left to buy, would leave a page that says nothing
  // waits.
  useBackToLastPage({
    page,
    rows: requests.length,
    totalPages: queue.data?.meta.totalPages ?? 1,
    settled:
      queue.data !== undefined && !queue.isPlaceholderData && !queue.isFetching && !queue.isError,
    onPage: setPage,
  });
  const waiting =
    queue.data === undefined ||
    (requests.length === 0 && (queue.isPlaceholderData || (queue.isFetching && page > 1)));
  // Once the new page's rows have come: until then the page being left stands in the list.
  const shownPage = queue.data?.meta.page;
  useEffect(() => {
    topRef.current?.scrollIntoView?.({ block: 'start' });
  }, [shownPage]);
  const required = useRequiredFields(
    [{ key: 'lines', label: t(`${P}.sections.lines`), ok: picks.length > 0 }],
    open,
  );
  const overFull = tooManySources(sourceCount(lines) + picks.length);

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      size="lg"
      title={t(`${P}.editor.addLines`)}
      required={required}
      onSave={() => {
        onAdd(picks);
        onClose();
      }}
      busy={false}
      error={null}
      saveLabel={t(`${P}.picking.confirm`)}
      saveDisabled={overFull}
    >
      <div ref={topRef} className="scroll-mt-4 space-y-4">
        {picks.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {t(`${P}.picking.selected`, { count: formatNumber(picks.length, locale) })}
            </p>
            <Button size="sm" variant="ghost" onClick={() => setPicks([])}>
              {t('common.clear')}
            </Button>
          </div>
        )}
        {overFull && (
          <p
            role="status"
            className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {t(`${P}.sourcesFull`)}
          </p>
        )}
        {queue.isError ? (
          <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
        ) : waiting ? (
          // An empty answer is said only once it is this page's own, and is not being asked again.
          <LoadingState />
        ) : requests.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {t('administration.purchaseRequests.sourcing.empty')}
          </p>
        ) : (
          <ul className="space-y-3" aria-busy={queue.isPlaceholderData}>
            {requests.map((request) => (
              <SourcingRequestCard
                key={request.id}
                request={request}
                rfqId={rfqId}
                lines={lines}
                picks={picks}
                onToggle={(pick) => setPicks((held) => togglePick(held, pick))}
              />
            ))}
          </ul>
        )}
        {queue.data !== undefined && queue.data.meta.totalPages > 1 && (
          <Pagination meta={queue.data.meta} onPageChange={setPage} />
        )}
      </div>
    </AdministrationDialogFrame>
  );
};
