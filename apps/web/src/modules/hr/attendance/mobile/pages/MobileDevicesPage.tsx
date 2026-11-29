// «أجهزة الحضور بالموبايل» — the phones employees punch from, and HR's three questions about them.
//
// Each employee registers ONE phone, once, in person: the welcome card on the phone asks, this
// screen answers. A request waits under «بانتظار الاعتماد» until HR types the six digits the phone
// shows (ApproveDeviceDialog) — or refuses it with a reason. An approved phone sits under
// «المعتمدة» with when it was approved, by whom, and when it last punched, and can lose its
// approval. Everything that ended — refused, revoked, or replaced by a newer phone — is «السجل».
//
// The tab is the SCOPE, as on the regularization queue: each one is a fixed status, so a worklist
// cannot be emptied by a stray filter. The search (`q`) is the person at the desk now; it follows
// the reader across the tabs («his history?») and is deliberately not remembered — tomorrow's
// first visitor is somebody else, and a remembered name would hide their request.
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type MobileAttendanceDeviceDto, type MobileDeviceStatus } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  ListView,
  Pagination,
  SearchInput,
  type Column,
  type Tone,
} from '../../../../../shared/ui';
import { CheckIcon, PhoneIcon } from '../../../../../shared/ui/icons';
import { relativeTimeText } from '../../../../../shared/lib/relative-time';
import { cn } from '../../../../../shared/lib/cn';
import { useMobileDevices } from '../mobile-attendance-api';
import { ApproveDeviceDialog } from '../components/ApproveDeviceDialog';
import {
  DecideDeviceDialog,
  DeviceEmployee,
  DevicePhone,
  deviceCount,
  deviceDateTime,
} from '../components/DecideDeviceDialog';

export const MOBILE_DEVICES_PAGE_SIZE = 25;

export const DEVICE_TABS = ['pending', 'active', 'history'] as const;
export type DeviceTab = (typeof DEVICE_TABS)[number];
const isTab = (value: string | null): value is DeviceTab =>
  DEVICE_TABS.includes(value as DeviceTab);

/**
 * The history is two statuses, and the list reads one at a time: the tab offers both as a choice
 * of its own. Revoked first — it is where «replaced by a newer phone» lands, so it is the one a
 * reader asking «why does his old phone not work?» needs.
 */
export const HISTORY_STATUSES = ['revoked', 'rejected'] as const;
type HistoryStatus = (typeof HISTORY_STATUSES)[number];
const isHistoryStatus = (value: string | null): value is HistoryStatus =>
  HISTORY_STATUSES.includes(value as HistoryStatus);

/** The exact query each tab asks — exported so a test seeds the same cache entry. */
export const deviceListParams = ({
  tab,
  historyStatus = 'revoked',
  q = '',
  page = 1,
}: {
  tab: DeviceTab;
  historyStatus?: HistoryStatus;
  q?: string;
  page?: number;
}): Record<string, string | number> => ({
  status: tab === 'history' ? historyStatus : tab,
  page,
  pageSize: MOBILE_DEVICES_PAGE_SIZE,
  ...(q.trim() === '' ? {} : { q: q.trim() }),
});

const STATUS_TONE: Record<MobileDeviceStatus, Tone> = {
  pending: 'warning',
  active: 'success',
  rejected: 'danger',
  revoked: 'neutral',
};

type Translate = ReturnType<typeof useT>;

/** Literal keys, so the module's i18n scan can see every one of them. */
const statusLabel = (status: MobileDeviceStatus, t: Translate): string => {
  switch (status) {
    case 'pending':
      return t('attendance.mobileDevices.status.pending');
    case 'active':
      return t('attendance.mobileDevices.status.active');
    case 'rejected':
      return t('attendance.mobileDevices.status.rejected');
    default:
      return t('attendance.mobileDevices.status.revoked');
  }
};

const tabLabel = (tab: DeviceTab, t: Translate): string => {
  switch (tab) {
    case 'pending':
      return t('attendance.mobileDevices.tab.pending');
    case 'active':
      return t('attendance.mobileDevices.tab.active');
    default:
      return t('attendance.mobileDevices.tab.history');
  }
};

const historyLabel = (status: HistoryStatus, t: Translate): string =>
  status === 'revoked'
    ? t('attendance.mobileDevices.history.revoked')
    : t('attendance.mobileDevices.history.rejected');

/**
 * «قبل 5 دقائق» keeps being true only if «now» moves: a request read at the desk for ten minutes
 * must not still say it arrived a minute ago. Started in an effect, so a render outside a browser
 * reads the clock once and schedules nothing.
 */
const useNow = (everyMs = 30_000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
};

/** An instant as two lines: Cairo's date and time, and how long ago that was. */
const When = ({
  iso,
  now,
  by,
}: {
  iso: string;
  now: number;
  /** Who acted then — «بواسطة …» under the time. */
  by?: string | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <div className="min-w-0 text-sm">
      <p className="whitespace-nowrap tabular-nums text-slate-800 dark:text-slate-100">
        {deviceDateTime(iso, locale)}
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {relativeTimeText(Date.parse(iso), now, locale)}
        {by !== undefined && by !== null && by.trim() !== '' && (
          <>
            {' · '}
            {t('attendance.mobileDevices.byName', { name: by })}
          </>
        )}
      </p>
    </div>
  );
};

interface Acting {
  kind: 'approve' | 'reject' | 'revoke';
  device: MobileAttendanceDeviceDto;
}

export const MobileDevicesPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const now = useNow();

  // The view lives in the URL, so a reload or a shared link opens the same tab, search and page.
  // Written with `replace`: narrowing a list is a view of this screen, not a place to go Back to.
  const [sp, setSp] = useSearchParams();
  const tabParam = sp.get('tab');
  const tab: DeviceTab = isTab(tabParam) ? tabParam : 'pending';
  const statusParam = sp.get('status');
  const historyStatus: HistoryStatus = isHistoryStatus(statusParam) ? statusParam : 'revoked';
  const q = sp.get('q') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };
  // `status` belongs to the history tab; leaving it drops the choice made there.
  const setTab = (value: DeviceTab): void =>
    patch({ tab: value === 'pending' ? null : value, status: null });
  const setHistoryStatus = (value: HistoryStatus): void =>
    patch({ status: value === 'revoked' ? null : value });
  const setQ = (value: string): void => patch({ q: value.trim() === '' ? null : value });
  const setPage = (next: number): void => patch({ page: next <= 1 ? null : String(next) }, false);

  const list = useMobileDevices(deviceListParams({ tab, historyStatus, q, page }));
  // The tab's count is everything waiting, whatever the search says — the same request the
  // pending tab's first page makes, so opening the screen asks once, not twice.
  const waiting = useMobileDevices(deviceListParams({ tab: 'pending' }));
  const waitingCount = waiting.data?.meta.totalItems;

  const [acting, setActing] = useState<Acting | null>(null);
  const close = (): void => setActing(null);

  // While a new page or search loads, the list keeps showing the last answer (the hook's
  // placeholder) so the table does not blink. That is only honest within one status: rows from
  // the tab just left would sit under this tab's columns and buttons — a pending phone offered a
  // revoke — so an answer about another status, or an empty one, waits as a loading table instead.
  const expected: MobileDeviceStatus = tab === 'history' ? historyStatus : tab;
  const items = list.data?.items ?? [];
  const stale =
    list.isPlaceholderData && (items.length === 0 || items.some((d) => d.status !== expected));
  const rows = stale ? [] : items;
  // A pager only where there is somewhere to page to — and always on a page past the first, so
  // deciding away the last row of page 2 still leaves the way back.
  const meta = stale ? undefined : list.data?.meta;
  const searching = q.trim() !== '';

  const employeeColumn: Column<MobileAttendanceDeviceDto> = {
    key: 'employee',
    header: t('attendance.mobileDevices.col.employee'),
    render: (d) => <DeviceEmployee employee={d.employee} />,
  };
  const phoneColumn: Column<MobileAttendanceDeviceDto> = {
    key: 'phone',
    header: t('attendance.mobileDevices.col.phone'),
    render: (d) => <DevicePhone device={d} />,
  };
  const requestedColumn: Column<MobileAttendanceDeviceDto> = {
    key: 'requestedAt',
    header: t('attendance.mobileDevices.col.requestedAt'),
    render: (d) => <When iso={d.requestedAt} now={now} />,
  };

  const columns: Column<MobileAttendanceDeviceDto>[] =
    tab === 'pending'
      ? [
          employeeColumn,
          phoneColumn,
          requestedColumn,
          {
            key: 'actions',
            header: t('attendance.mobileDevices.col.actions'),
            align: 'end',
            render: (d) => (
              <span className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  leftIcon={<CheckIcon className="h-4 w-4" />}
                  onClick={() => setActing({ kind: 'approve', device: d })}
                  data-device-action="approve"
                >
                  {t('attendance.mobileDevices.action.approve')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost-danger"
                  onClick={() => setActing({ kind: 'reject', device: d })}
                  data-device-action="reject"
                >
                  {t('attendance.mobileDevices.action.reject')}
                </Button>
              </span>
            ),
          },
        ]
      : tab === 'active'
        ? [
            employeeColumn,
            phoneColumn,
            requestedColumn,
            {
              key: 'approved',
              header: t('attendance.mobileDevices.col.approved'),
              render: (d) =>
                d.decidedAt === null ? (
                  <span className="text-slate-400">—</span>
                ) : (
                  <When iso={d.decidedAt} now={now} by={d.decidedByName} />
                ),
            },
            {
              key: 'lastPunch',
              header: t('attendance.mobileDevices.col.lastPunch'),
              render: (d) =>
                d.lastPunchAt === null ? (
                  <span className="text-sm text-slate-400 dark:text-slate-500">
                    {t('attendance.mobileDevices.neverPunched')}
                  </span>
                ) : (
                  <When iso={d.lastPunchAt} now={now} />
                ),
            },
            {
              key: 'actions',
              header: t('attendance.mobileDevices.col.actions'),
              align: 'end',
              render: (d) => (
                <Button
                  size="sm"
                  variant="ghost-danger"
                  onClick={() => setActing({ kind: 'revoke', device: d })}
                  data-device-action="revoke"
                >
                  {t('attendance.mobileDevices.action.revoke')}
                </Button>
              ),
            },
          ]
        : [
            employeeColumn,
            phoneColumn,
            requestedColumn,
            {
              key: 'status',
              header: t('attendance.mobileDevices.col.status'),
              render: (d) => <Badge tone={STATUS_TONE[d.status]}>{statusLabel(d.status, t)}</Badge>,
            },
            {
              key: 'reason',
              header: t('attendance.mobileDevices.col.reason'),
              className: 'max-w-xs',
              render: (d) =>
                d.reason === null || d.reason.trim() === '' ? (
                  <span className="text-slate-400">—</span>
                ) : (
                  <p className="whitespace-pre-line break-words text-sm text-slate-700 dark:text-slate-200">
                    <bdi>{d.reason}</bdi>
                  </p>
                ),
            },
            {
              key: 'decided',
              header: t('attendance.mobileDevices.col.decided'),
              render: (d) =>
                d.decidedAt === null ? (
                  <span className="text-slate-400">—</span>
                ) : (
                  <When iso={d.decidedAt} now={now} by={d.decidedByName} />
                ),
            },
          ];

  const empty: ReactNode = searching ? (
    <EmptyState title={t('attendance.mobileDevices.empty.search')} />
  ) : tab === 'pending' ? (
    <EmptyState
      icon={<PhoneIcon className="h-10 w-10" />}
      title={t('attendance.mobileDevices.empty.pending')}
      description={t('attendance.mobileDevices.empty.pendingHint')}
    />
  ) : tab === 'active' ? (
    <EmptyState
      icon={<PhoneIcon className="h-10 w-10" />}
      title={t('attendance.mobileDevices.empty.active')}
    />
  ) : historyStatus === 'revoked' ? (
    <EmptyState title={t('attendance.mobileDevices.empty.revoked')} />
  ) : (
    <EmptyState title={t('attendance.mobileDevices.empty.rejected')} />
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('attendance.mobileDevices.title')}
        breadcrumbs={[
          { label: t('attendance.module.title') },
          { label: t('attendance.mobileDevices.title') },
        ]}
      />

      <div
        className="mb-4 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
        role="tablist"
        aria-label={t('attendance.mobileDevices.title')}
      >
        {DEVICE_TABS.map((key) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            data-device-tab={key}
            onClick={() => setTab(key)}
            className={cn(
              'inline-flex items-center gap-2 rounded-t-lg px-4 py-2 text-sm',
              tab === key
                ? 'border-b-2 border-brand-600 font-semibold text-brand-700 dark:text-brand-300'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200',
            )}
          >
            {tabLabel(key, t)}
            {key === 'pending' && waitingCount !== undefined && (
              <span
                data-waiting-count={waitingCount}
                className={cn(
                  'min-w-[1.5rem] rounded-full px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums',
                  waitingCount > 0
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                )}
              >
                {deviceCount(waitingCount, locale)}
              </span>
            )}
          </button>
        ))}
      </div>

      <ListView
        search={
          <SearchInput
            className="w-full sm:w-72"
            value={q}
            onChange={setQ}
            placeholder={t('attendance.mobileDevices.search')}
          />
        }
        {...(tab === 'history'
          ? {
              filters: (
                <div
                  role="radiogroup"
                  aria-label={t('attendance.mobileDevices.col.status')}
                  className="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
                >
                  {HISTORY_STATUSES.map((status) => (
                    <button
                      key={status}
                      type="button"
                      role="radio"
                      aria-checked={historyStatus === status}
                      data-history-status={status}
                      onClick={() => setHistoryStatus(status)}
                      className={cn(
                        'rounded-md px-3 py-1.5 text-sm',
                        historyStatus === status
                          ? 'bg-slate-900 font-medium text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      {historyLabel(status, t)}
                    </button>
                  ))}
                </div>
              ),
            }
          : {})}
        {...(meta !== undefined && (meta.totalPages > 1 || page > 1)
          ? { pagination: <Pagination meta={meta} onPageChange={setPage} /> }
          : {})}
      >
        <DataTable
          embedded
          hoverable
          columns={columns}
          rows={rows}
          rowKey={(d) => d.id}
          loading={list.isLoading || stale}
          error={list.isError ? list.error : undefined}
          onRetry={() => void list.refetch()}
          empty={empty}
        />
      </ListView>

      {acting?.kind === 'approve' && (
        <ApproveDeviceDialog key={acting.device.id} device={acting.device} onClose={close} />
      )}
      {(acting?.kind === 'reject' || acting?.kind === 'revoke') && (
        <DecideDeviceDialog
          key={`${acting.kind}-${acting.device.id}`}
          device={acting.device}
          decision={acting.kind}
          onClose={close}
        />
      )}
    </PageContainer>
  );
};
