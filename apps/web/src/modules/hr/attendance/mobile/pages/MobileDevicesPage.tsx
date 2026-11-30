// «موبايلات الحضور» — the phones employees punch from, and HR's one action on them.
//
// Each employee registers ONE phone, from the welcome card on that phone, and it is theirs at once
// — there is no approval step (owner, 2026-11-30: «هو يسجل بالموبايل واحنا نسجل موبايله وخلاص»).
// «المسجّلة» lists the phones registered now: who, which phone, since when, and when it last
// punched. Its one action is «حذف الموبايل» (a new phone, a lost one), after which the employee
// registers the new phone the same way. «المحذوفة» keeps every removal: when, by whom, and why.
//
// The tab is the SCOPE, as on the regularization queue: each one is a fixed status, so a list
// cannot be emptied by a stray filter. The search (`q`) is the person being asked about; it follows
// the reader across the tabs («his old phone?») and is deliberately not remembered — the next
// question is about somebody else.
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type MobileAttendanceDeviceDto, type MobileDeviceStatus } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { useCan } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import {
  Button,
  DataTable,
  EmptyState,
  ListView,
  Pagination,
  SearchInput,
  type Column,
} from '../../../../../shared/ui';
import { PhoneIcon } from '../../../../../shared/ui/icons';
import { relativeTimeText } from '../../../../../shared/lib/relative-time';
import { cn } from '../../../../../shared/lib/cn';
import { useMobileDevices } from '../mobile-attendance-api';
import {
  DeviceEmployee,
  DevicePhone,
  RevokeDeviceDialog,
  deviceDateTime,
} from '../components/RevokeDeviceDialog';

export const MOBILE_DEVICES_PAGE_SIZE = 25;

/** The permission behind «حذف الموبايل» — the same key the server's revoke route checks. */
export const REVOKE_DEVICE_PERMISSION = 'attendanceMobileDevice.revoke';

/** One tab a status: the phones registered now (the default), and the ones HR removed. */
export const DEVICE_TABS = ['active', 'revoked'] as const satisfies readonly MobileDeviceStatus[];
export type DeviceTab = (typeof DEVICE_TABS)[number];
const isTab = (value: string | null): value is DeviceTab =>
  DEVICE_TABS.includes(value as DeviceTab);

/** The exact query each tab asks — exported so a test seeds the same cache entry. */
export const deviceListParams = ({
  tab,
  q = '',
  page = 1,
}: {
  tab: DeviceTab;
  q?: string;
  page?: number;
}): Record<string, string | number> => ({
  status: tab,
  page,
  pageSize: MOBILE_DEVICES_PAGE_SIZE,
  ...(q.trim() === '' ? {} : { q: q.trim() }),
});

type Translate = ReturnType<typeof useT>;

/** Literal keys, so the module's i18n scan can see every one of them. */
const tabLabel = (tab: DeviceTab, t: Translate): string =>
  tab === 'active'
    ? t('attendance.mobileDevices.tab.active')
    : t('attendance.mobileDevices.tab.revoked');

/**
 * «قبل 5 دقائق» keeps being true only if «now» moves: a list read for ten minutes must not still
 * say a phone punched a minute ago. Started in an effect, so a render outside a browser reads the
 * clock once and schedules nothing.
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

const Dash = (): JSX.Element => <span className="text-slate-400">—</span>;

export const MobileDevicesPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const now = useNow();
  const mayRevoke = can(REVOKE_DEVICE_PERMISSION);

  // The view lives in the URL, so a reload or a shared link opens the same tab, search and page.
  // Written with `replace`: narrowing a list is a view of this screen, not a place to go Back to.
  const [sp, setSp] = useSearchParams();
  const tabParam = sp.get('tab');
  const tab: DeviceTab = isTab(tabParam) ? tabParam : 'active';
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
  const setTab = (value: DeviceTab): void => patch({ tab: value === 'active' ? null : value });
  const setQ = (value: string): void => patch({ q: value.trim() === '' ? null : value });
  const setPage = (next: number): void => patch({ page: next <= 1 ? null : String(next) }, false);

  const list = useMobileDevices(deviceListParams({ tab, q, page }));

  const [removing, setRemoving] = useState<MobileAttendanceDeviceDto | null>(null);

  // While a new page or search loads, the list keeps showing the last answer (the hook's
  // placeholder) so the table does not blink. That is only honest within one status: rows from
  // the tab just left would sit under this tab's columns — a removed phone offered a removal — so
  // an answer about the other status, or an empty one, waits as a loading table instead.
  const items = list.data?.items ?? [];
  const stale =
    list.isPlaceholderData && (items.length === 0 || items.some((d) => d.status !== tab));
  const rows = stale ? [] : items;
  // A pager only where there is somewhere to page to — and always on a page past the first, so
  // removing the last row of page 2 still leaves the way back.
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
  const registeredColumn: Column<MobileAttendanceDeviceDto> = {
    key: 'registeredAt',
    header: t('attendance.mobileDevices.col.registeredAt'),
    render: (d) => <When iso={d.registeredAt} now={now} />,
  };
  const lastPunchColumn: Column<MobileAttendanceDeviceDto> = {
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
  };

  const actionsColumn: Column<MobileAttendanceDeviceDto> = {
    key: 'actions',
    header: t('attendance.mobileDevices.col.actions'),
    align: 'end',
    render: (d) => (
      <Button
        size="sm"
        variant="ghost-danger"
        onClick={() => setRemoving(d)}
        data-device-action="revoke"
      >
        {t('attendance.mobileDevices.action.revoke')}
      </Button>
    ),
  };

  const columns: Column<MobileAttendanceDeviceDto>[] =
    tab === 'active'
      ? [
          employeeColumn,
          phoneColumn,
          registeredColumn,
          lastPunchColumn,
          // The one action, for those who hold it; without it the list only reads.
          ...(mayRevoke ? [actionsColumn] : []),
        ]
      : [
          employeeColumn,
          phoneColumn,
          registeredColumn,
          {
            key: 'removed',
            header: t('attendance.mobileDevices.col.removed'),
            render: (d) =>
              d.revokedAt === null ? (
                <Dash />
              ) : (
                <When iso={d.revokedAt} now={now} by={d.revokedByName} />
              ),
          },
          {
            key: 'reason',
            header: t('attendance.mobileDevices.col.reason'),
            className: 'max-w-xs',
            render: (d) =>
              d.reason === null || d.reason.trim() === '' ? (
                <Dash />
              ) : (
                <p className="whitespace-pre-line break-words text-sm text-slate-700 dark:text-slate-200">
                  <bdi>{d.reason}</bdi>
                </p>
              ),
          },
        ];

  const empty: ReactNode = searching ? (
    <EmptyState title={t('attendance.mobileDevices.empty.search')} />
  ) : tab === 'active' ? (
    <EmptyState
      icon={<PhoneIcon className="h-10 w-10" />}
      title={t('attendance.mobileDevices.empty.active')}
      description={t('attendance.mobileDevices.empty.activeHint')}
    />
  ) : (
    <EmptyState title={t('attendance.mobileDevices.empty.revoked')} />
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

      {removing !== null && mayRevoke && (
        <RevokeDeviceDialog key={removing.id} device={removing} onClose={() => setRemoving(null)} />
      )}
    </PageContainer>
  );
};
