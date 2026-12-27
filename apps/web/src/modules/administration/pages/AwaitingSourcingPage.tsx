// What is still to be bought «بانتظار الشراء» (P3 plan §7.7, §9.4): every approved purchase-request
// line in the reader's reach with something left to buy, under its request, in the order the API
// sends them — the oldest approval first. Written after the module's other work list
// (`AwaitingDecisionPage`), in the board frame (OD-83 B): only the rows scroll.
//
// ONE ROW PER LINE, UNDER A LINE THAT NAMES THE REQUEST, whose number opens it. The list takes a page
// and nothing else, so the page offers no filter, sort or search; and a row opens nothing: it is a
// line, not a record, and a mis-click would lose the ticks.
//
// TICKED LINES MAKE A DRAFT of a request for quotation, across the requests on the page shown. Lines
// of one item and one note become one line of it (`addQueueLines`), and the draft opens in its
// editor, which adds more from this same list. The RFQs that already cite a line are shown beside
// it and hold nothing back: citing a line claims none of it.
//
// THE DRAFT IS FILED ON THE READER'S OWN BRANCH (OD-22 A), so another branch chosen in the top bar
// holds the create back. It is said before anything is ticked, since changing the branch reloads the
// page and loses the ticks. A refused create names each line by its item: the reader never saw the
// draft's lines numbered.
//
// It has no sidebar row and no tile (OD-62 A): the purchase requests' register and the register of
// the requests for quotation open it.
import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestSourceableLineDto,
  type AdministrationRfqDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { BulkActionBar } from '../../../shared/ui/BulkActionBar';
import { Button } from '../../../shared/ui/Button';
import { Pagination } from '../../../shared/ui/Pagination';
import { PlusIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useTableSelection } from '../../../shared/ui/useTableSelection';
import { ApiError, getActiveBranch, unansweredAs } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { usePurchaseRequestsAwaitingSourcing } from '../api/purchase-requests-queries';
import { useCreateRfq } from '../api/rfqs-queries';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { RfqCitations } from '../components/RfqCitations';
import { formatYmd } from '../lib/purchase-request-view';
import { addQueueLines, rfqCreateBody, type RfqLineForm } from '../lib/rfq-form';
import { branchHoldsBackCreate, tooManySources } from '../lib/rfq-view';
import { rfqRefusalAlert } from '../lib/refusals';

/** A page of requests, the contract's own size for this list. */
const DEFAULT_PAGE_SIZE = 50;

const P = 'administration.purchaseRequests';
const RFQ = 'administration.rfqs';

type Translate = ReturnType<typeof useT>;

/** One line of the queue, with the request it is of. */
export interface QueueRow {
  request: AdministrationPurchaseRequestAwaitingSourcingDto;
  line: AdministrationPurchaseRequestSourceableLineDto;
}

/**
 * How wide a request's line may grow: the table keeps it at the start edge while the rows scroll
 * sideways, so one wider than a phone's screen would hide its own end. No theme step is that width.
 */
const GROUP_LABEL_WIDTH = 'max-w-[calc(100vw-8rem)]';

/** A request, named over its lines: its number, who asked for it, where, and by when. */
const RequestLabel = ({
  request,
}: {
  request: AdministrationPurchaseRequestAwaitingSourcingDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <span className={`inline-flex flex-wrap items-baseline gap-x-3 gap-y-0.5 ${GROUP_LABEL_WIDTH}`}>
      <Link
        to={`/administration/purchase-requests/${request.id}`}
        dir="ltr"
        className="whitespace-nowrap font-mono text-xs text-brand-700 hover:underline dark:text-brand-300"
      >
        {request.number}
      </Link>
      {/* Stored in Arabic (D-22): isolated, so an English screen keeps its own side. */}
      <span dir="auto">{request.requesterName}</span>
      {request.departmentName !== null && <span>{localized(request.departmentName, locale)}</span>}
      <span>{localized(request.branchName, locale)}</span>
      {request.neededBy !== null && (
        <span className="whitespace-nowrap">
          {t(`${P}.columns.neededBy`)}: {formatYmd(request.neededBy, locale)}
        </span>
      )}
    </span>
  );
};

/**
 * Says a draft was saved and answers where it opens: its editor for a reader who may edit, else its
 * record. A 204 (`made` undefined) opens nothing — the reader may create an RFQ and not read it.
 */
export const sayCreated = (
  made: AdministrationRfqDetailDto | undefined,
  mayEdit: boolean,
  t: Translate,
): string | null => {
  if (made === undefined) {
    toast.success(t(`${RFQ}.created`), t(`${RFQ}.createdUnread`));
    return null;
  }
  toast.success(t(`${RFQ}.created`));
  return `/administration/rfqs/${made.id}${mayEdit ? '/edit' : ''}`;
};

/**
 * Says why no draft was saved, each line by the item it is of. A create that left and met no answer
 * may have saved one (ADR-044 decision 2): it is never called «not created», but warned of under a
 * neutral title, and the queue read again shows the draft beside its lines if there is one.
 */
export const sayCreateRefused = (
  error: unknown,
  sent: readonly RfqLineForm[],
  locale: Locale,
  t: Translate,
): void => {
  if (!(error instanceof ApiError) && unansweredAs(error) !== 'notSent') {
    toast.warning(t(`${RFQ}.createUnanswered`), errorMessage(error, locale));
    return;
  }
  toast.error(
    t(`${RFQ}.createFailed`),
    rfqRefusalAlert(error, locale, t, {
      itemName: (index) => {
        const line = sent[index];
        return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
      },
    }),
  );
};

export const AwaitingSourcingPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const homeBranch = useAppSelector((state) => state.auth.me?.branchId ?? null);
  const [sp, setSp] = useSearchParams();
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const patch = (updates: Record<string, string | null>, options?: { replace: boolean }): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    setSp(next, options);
  };

  const params = useMemo(() => ({ page, pageSize }), [page, pageSize]);
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    usePurchaseRequestsAwaitingSourcing(params);
  const rows = useMemo(
    (): QueueRow[] =>
      (data?.items ?? []).flatMap((request) => request.lines.map((line) => ({ request, line }))),
    [data],
  );
  const noRequest = data?.items.length === 0;
  // The last request of the last page, once nothing of it is left to buy, would leave a page that says nothing
  // waits. Replaced in the address, so that Back does not lead to the emptied page again.
  useBackToLastPage({
    page,
    rows: data?.items.length ?? 0,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, { replace: true }),
  });
  const rowIds = useMemo(() => rows.map((row) => row.line.lineId), [rows]);
  const selection = useTableSelection(rowIds);
  const create = useCreateRfq();

  const mayCreate = can('administrationRfq.create');
  // The branch is the tab's own and a switch reloads the page, so it needs no subscription.
  const wrongBranch = mayCreate && branchHoldsBackCreate(getActiveBranch(), homeBranch);
  const tooMany = tooManySources(selection.count);
  const reason = wrongBranch
    ? t(`${RFQ}.refusals.branchOutOfReach`)
    : tooMany
      ? t(`${RFQ}.sourcesFull`)
      : null;
  const why =
    reason === null ? null : (
      <span className="text-xs text-amber-700 dark:text-amber-400" role="note">
        {reason}
      </span>
    );

  const createDraft = async (): Promise<void> => {
    let opened = 0;
    const lines = addQueueLines(
      [],
      rows.filter((row) => selection.selectedIds.has(row.line.lineId)),
      () => {
        opened += 1;
        return `new-${opened}`;
      },
    );
    try {
      const made = await create.mutateAsync(rfqCreateBody(lines));
      selection.clear();
      const path = sayCreated(made, can('administrationRfq.edit'), t);
      if (path !== null) navigate(path);
    } catch (failure) {
      sayCreateRefused(failure, lines, locale, t);
    }
  };

  // A request line's own columns, written as its record writes them. The queue's row does not say
  // whether the item is one the stores keep, so no line is marked here.
  const columns: Column<QueueRow>[] = [
    {
      key: 'itemCode',
      header: t(`${P}.lines.itemCode`),
      render: ({ line }) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {line.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${P}.lines.item`),
      render: ({ line }) => localized(line.itemName, locale),
    },
    {
      key: 'unit',
      header: t(`${P}.lines.unit`),
      render: ({ line }) => (line.unitName === null ? '—' : localized(line.unitName, locale)),
    },
    {
      key: 'stillToBuy',
      header: t(`${P}.sourcing.stillToBuy`),
      align: 'end',
      render: ({ line }) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(line.sourceableQty, locale)}
        </span>
      ),
    },
    {
      key: 'notes',
      header: t(`${P}.lines.notes`),
      render: ({ line }) => (line.notes === null ? '—' : <span dir="auto">{line.notes}</span>),
    },
    {
      key: 'citations',
      header: t(`${RFQ}.columns.citations`),
      render: ({ line }) =>
        line.rfqs.length === 0 ? '—' : <RfqCitations rfqs={line.rfqs} linked />,
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t(`${P}.sourcing.title`)}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            {
              label: t('administration.nav.purchaseRequests'),
              to: '/administration/purchase-requests',
            },
            { label: t(`${P}.sourcing.title`) },
          ]}
        />

        {/* Before a tick, over the table; once the bar shows, beside its button — never twice. */}
        {selection.count === 0 && why}
        <BulkActionBar count={selection.count} onClear={selection.clear}>
          <Button
            size="sm"
            leftIcon={<PlusIcon className="h-4 w-4" />}
            loading={create.isPending}
            disabled={reason !== null}
            data-rfq-create=""
            onClick={() => void createDraft()}
          >
            {t(`${RFQ}.create`)}
          </Button>
          {why}
        </BulkActionBar>

        <div className={BOARD_TABLE_FILL}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.line.lineId}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRequest && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            {...(mayCreate ? { selection } : {})}
            group={{
              of: (row) => row.request.id,
              label: (id) => {
                const request = data?.items.find((one) => one.id === id);
                return request === undefined ? null : <RequestLabel request={request} />;
              },
              count: (n) => formatNumber(n, locale),
            }}
            empty={t(`${P}.sourcing.empty`)}
            stickyHead
          />
        </div>
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) })}
            onPageSizeChange={(size) => patch({ size: String(size), page: null })}
          />
        )}
      </div>
    </PageContainer>
  );
};
