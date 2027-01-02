// The documents awaiting a decision «بانتظار القرار»: every purchase request (P2 plan §9.2, §9.5), every
// purchase order (P4 plan §9.4), every stock adjustment (P5 plan §9.4), or every material request (P6 plan
// §9.4), in `pendingApproval` that the reader's `.approve` grant of that document reaches, oldest submission
// first. Written after the module's purchase-request register, in its board frame (OD-83 B): the title keeps
// its place, the pager keeps its place below, and only the rows scroll.
//
// It is a work list, not "mine to decide now" (P2 plan §4.1): a holder whose own rung is settled
// still sees the document, as does a holder of a higher rung, who may decide early. A row opens the
// record, whose approval panel says whether the reader may decide; every decision is a dialog
// there, never here. The list takes a page and nothing else, so the page offers no filter, sort or
// search. It has no sidebar row and no tile (OD-62 A): the register's action and the home's count
// open it.
//
// ALL BUT A PURCHASE REQUEST SAY SINCE WHEN THEY WAIT on their present step, in days of the calendar in
// Cairo, while the rows stand by when they were submitted: so that column need not fall from row to row.
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  type AdministrationMaterialRequestAwaitingDecisionDto,
  type AdministrationPurchaseOrderAwaitingDecisionDto,
  type AdministrationPurchaseRequestDto,
  type AdministrationStockAdjustmentAwaitingDecisionDto,
  type Locale,
  type PageMeta,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { Pagination } from '../../../shared/ui/Pagination';
import { getActiveBranch } from '../../../shared/lib/api-client';
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatRelativeTime,
  localized,
} from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useMaterialRequestsAwaitingDecision } from '../api/material-requests-queries';
import { usePurchaseOrdersAwaitingDecision } from '../api/purchase-orders-queries';
import { usePurchaseRequestsAwaitingDecision } from '../api/purchase-requests-queries';
import { useStockAdjustmentsAwaitingDecision } from '../api/stock-adjustments-queries';
import { seesSeveralBranches, waitedDays } from '../lib/purchase-order-view';
import { BuyerName } from './PurchaseOrdersPage';

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.purchaseRequests';
const ORDERS = 'administration.purchaseOrders';
const ADJUSTMENTS = 'administration.stockAdjustments';

type Awaited = 'request' | 'order' | 'adjustment' | 'material';

/** Each document's register: its name, its address, the key it opens under, and its empty words. */
const REGISTERS = {
  request: {
    name: 'administration.nav.purchaseRequests',
    path: '/administration/purchase-requests',
    view: 'administrationPurchaseRequest.view',
    empty: `${P}.awaiting.empty`,
  },
  order: {
    name: 'administration.nav.purchaseOrders',
    path: '/administration/purchase-orders',
    view: 'administrationPurchaseOrder.view',
    empty: `${ORDERS}.awaiting.empty`,
  },
  adjustment: {
    name: 'administration.nav.stockAdjustments',
    path: '/administration/stock-adjustments',
    view: 'administrationStockAdjustment.view',
    empty: `${ADJUSTMENTS}.awaiting.empty`,
  },
  material: {
    name: 'administration.nav.materialRequests',
    path: '/administration/material-requests',
    view: 'administrationMaterialRequest.view',
    empty: 'administration.materialRequests.awaiting.empty',
  },
} as const;

type Patch = (updates: Record<string, string | null>, options?: { replace: boolean }) => void;

/** The page and its size, kept in the address: all that any of the lists takes. */
const useAwaitingPage = (): { params: { page: number; pageSize: number }; patch: Patch } => {
  const [sp, setSp] = useSearchParams();
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const patch: Patch = (updates, options) => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    setSp(next, options);
  };

  const params = useMemo(() => ({ page, pageSize }), [page, pageSize]);
  return { params, patch };
};

/** What each document's list is drawn in. */
const AwaitingBoard = <Row extends { id: string }>({
  of,
  query: { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch },
  columns,
  page,
  patch,
}: {
  of: Awaited;
  query: {
    data: { items: Row[]; meta: PageMeta } | undefined;
    isLoading: boolean;
    isFetching: boolean;
    isPlaceholderData: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  columns: Column<Row>[];
  page: number;
  patch: Patch;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const register = REGISTERS[of];
  // The last row of the last page, once decided, would leave a page that says nothing waits. Replaced in
  // the address, so that Back does not lead to the emptied page again. An empty answer kept from before is
  // read again first: more may wait there by now.
  useBackToLastPage({
    page,
    rows: data?.items.length ?? 0,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, { replace: true }),
  });

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t(`${P}.awaiting.title`)}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            // The register opens under `.view`; an approver holding `.approve` alone would meet
            // the forbidden page there, so its crumb is a link only for a `.view` holder.
            can(register.view)
              ? { label: t(register.name), to: register.path }
              : { label: t(register.name) },
            { label: t(`${P}.awaiting.title`) },
          ]}
        />

        <div className={BOARD_TABLE_FILL}>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(row) => row.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={
              isLoading ||
              (data?.items.length === 0 && (isPlaceholderData || (isFetching && page > 1)))
            }
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(row) => navigate(`${register.path}/${row.id}`)}
            empty={t(register.empty)}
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

const RequestsAwaiting = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { params, patch } = useAwaitingPage();
  const query = usePurchaseRequestsAwaitingDecision(params);

  // The register's cells, written as the register writes them: a request waiting here always has
  // its number, since it took one on submission.
  const columns: Column<AdministrationPurchaseRequestDto>[] = [
    {
      key: 'number',
      header: t(`${P}.columns.number`),
      render: (request) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {request.number ?? '—'}
        </span>
      ),
    },
    {
      key: 'requester',
      header: t(`${P}.columns.requester`),
      // Stored in Arabic (D-22): isolated in its cell so an English screen keeps its own side.
      render: (request) => <span dir="auto">{request.requesterName}</span>,
    },
    {
      key: 'department',
      header: t(`${P}.columns.department`),
      render: (request) =>
        request.departmentName === null ? '—' : localized(request.departmentName, locale),
    },
    {
      key: 'branch',
      header: t(`${P}.columns.branch`),
      render: (request) => localized(request.branchName, locale),
    },
    {
      key: 'submittedAt',
      header: t(`${P}.columns.submitted`),
      render: (request) =>
        request.submittedAt === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">{formatDate(request.submittedAt, locale)}</span>
        ),
    },
    {
      key: 'lines',
      header: t(`${P}.columns.lines`),
      align: 'end',
      render: (request) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(request.lineCount, locale)}
        </span>
      ),
    },
  ];

  return (
    <AwaitingBoard of="request" query={query} columns={columns} page={params.page} patch={patch} />
  );
};

const OrdersAwaiting = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const { params, patch } = useAwaitingPage();
  const query = usePurchaseOrdersAwaitingDecision(params);

  // The register's cells, with the order's lines and its wait after them. The status is one for all.
  const columns: Column<AdministrationPurchaseOrderAwaitingDecisionDto>[] = [
    {
      key: 'number',
      header: t(`${ORDERS}.columns.number`),
      render: (order) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {order.number ?? '—'}
        </span>
      ),
    },
    {
      key: 'supplier',
      header: t(`${ORDERS}.columns.supplier`),
      render: (order) => <span dir="auto">{localized(order.supplier.name, locale)}</span>,
    },
    // As on the register, but by the grant this list is read under.
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationPurchaseOrder.approve')
      ? [
          {
            key: 'branch',
            header: t(`${ORDERS}.columns.branch`),
            render: (order: AdministrationPurchaseOrderAwaitingDecisionDto) =>
              localized(order.branchName, locale),
          },
        ]
      : []),
    {
      key: 'finalTotal',
      header: t(`${ORDERS}.columns.finalTotal`),
      align: 'end',
      render: (order) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatMoney(order.finalTotal, order.currency, locale)}
        </span>
      ),
    },
    {
      key: 'buyer',
      header: t(`${ORDERS}.columns.buyer`),
      render: (order) => <BuyerName userId={order.createdByUserId} />,
    },
    {
      key: 'lines',
      header: t(`${P}.columns.lines`),
      align: 'end',
      render: (order) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(order.lineCount, locale)}
        </span>
      ),
    },
    {
      key: 'waiting',
      header: t(`${ORDERS}.columns.waiting`),
      render: (order) =>
        order.waitingSince === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">
            {formatRelativeTime(-waitedDays(order.waitingSince, new Date()), 'day', locale)}
          </span>
        ),
    },
  ];

  return (
    <AwaitingBoard of="order" query={query} columns={columns} page={params.page} patch={patch} />
  );
};

const AdjustmentsAwaiting = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const { params, patch } = useAwaitingPage();
  const query = useStockAdjustmentsAwaitingDecision(params);

  // The register's cells, with the wait in place of the day it was written. The status is one for all.
  const columns: Column<AdministrationStockAdjustmentAwaitingDecisionDto>[] = [
    {
      key: 'number',
      header: t(`${ADJUSTMENTS}.columns.number`),
      render: (adjustment) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {adjustment.number ?? '—'}
        </span>
      ),
    },
    {
      key: 'warehouse',
      header: t(`${ADJUSTMENTS}.columns.warehouse`),
      render: ({ warehouse }) => (
        <>
          <span className="block">{localized(warehouse.name, locale)}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            <span dir="ltr" className="whitespace-nowrap font-mono">
              {warehouse.code}
            </span>
          </span>
        </>
      ),
    },
    // As on the register, but by the grant this list is read under.
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationStockAdjustment.approve')
      ? [
          {
            key: 'branch',
            header: t(`${ADJUSTMENTS}.columns.branch`),
            render: (adjustment: AdministrationStockAdjustmentAwaitingDecisionDto) =>
              localized(adjustment.branchName, locale),
          },
        ]
      : []),
    {
      key: 'writtenBy',
      header: t(`${ADJUSTMENTS}.columns.writtenBy`),
      render: (adjustment) => <BuyerName userId={adjustment.createdByUserId} />,
    },
    {
      key: 'lines',
      header: t(`${ADJUSTMENTS}.columns.lines`),
      align: 'end',
      render: (adjustment) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(adjustment.lineCount, locale)}
        </span>
      ),
    },
    {
      key: 'waiting',
      header: t(`${ADJUSTMENTS}.columns.waiting`),
      render: (adjustment) =>
        adjustment.waitingSince === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">
            {formatRelativeTime(-waitedDays(adjustment.waitingSince, new Date()), 'day', locale)}
          </span>
        ),
    },
  ];

  return (
    <AwaitingBoard
      of="adjustment"
      query={query}
      columns={columns}
      page={params.page}
      patch={patch}
    />
  );
};

const MaterialRequestsAwaiting = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const { params, patch } = useAwaitingPage();
  const query = useMaterialRequestsAwaitingDecision(params);

  // The register's cells, with the wait in place of the day it was written. The states are one for all.
  const columns: Column<AdministrationMaterialRequestAwaitingDecisionDto>[] = [
    {
      key: 'number',
      header: t(`${P}.columns.number`),
      render: (request) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {request.number ?? '—'}
        </span>
      ),
    },
    {
      key: 'requester',
      header: t(`${P}.columns.requester`),
      // Stored in Arabic (D-22): isolated in its cell so an English screen keeps its own side.
      render: (request) => <span dir="auto">{request.requesterName}</span>,
    },
    {
      key: 'department',
      header: t(`${P}.columns.department`),
      render: (request) =>
        request.departmentName === null ? '—' : localized(request.departmentName, locale),
    },
    {
      key: 'warehouse',
      header: t(`${ADJUSTMENTS}.columns.warehouse`),
      render: ({ warehouse }) => (
        <>
          <span className="block">{localized(warehouse.name, locale)}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            <span dir="ltr" className="whitespace-nowrap font-mono">
              {warehouse.code}
            </span>
          </span>
        </>
      ),
    },
    // As on the register, but by the grant this list is read under.
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationMaterialRequest.approve')
      ? [
          {
            key: 'branch',
            header: t(`${P}.columns.branch`),
            render: (request: AdministrationMaterialRequestAwaitingDecisionDto) =>
              localized(request.branchName, locale),
          },
        ]
      : []),
    {
      key: 'lines',
      header: t(`${P}.columns.lines`),
      align: 'end',
      render: (request) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(request.lineCount, locale)}
        </span>
      ),
    },
    {
      key: 'waiting',
      header: t(`${ADJUSTMENTS}.columns.waiting`),
      render: (request) =>
        request.waitingSince === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">
            {formatRelativeTime(-waitedDays(request.waitingSince, new Date()), 'day', locale)}
          </span>
        ),
    },
  ];

  return (
    <AwaitingBoard of="material" query={query} columns={columns} page={params.page} patch={patch} />
  );
};

/** Each document's list: named one by one, so a new document cannot fall into another's. */
const LISTS: Readonly<Record<Awaited, () => JSX.Element>> = {
  request: RequestsAwaiting,
  order: OrdersAwaiting,
  adjustment: AdjustmentsAwaiting,
  material: MaterialRequestsAwaiting,
};

export const AwaitingDecisionPage = ({ of }: { of: Awaited }): JSX.Element => {
  const List = LISTS[of];
  return <List />;
};
