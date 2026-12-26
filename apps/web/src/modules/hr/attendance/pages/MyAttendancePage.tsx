// My Attendance — the self-service home (AT-6), the My Leave shape. It reads `/days/me`,
// `/days/me/summary` and `/regularizations/me`, all of which are own-scope BY CONSTRUCTION on the
// server: they resolve the caller's own employee link and accept no employee filter at all, so
// this screen cannot be pointed at anybody else's days however its query string is edited.
//
// IT IS THE SAME VIEW HR SEES, READ-ONLY. The figures, the calendar, the charts and the record are
// the ones on the employee's page; what is missing is the acting — no decide button, and no export
// unless the login happens to hold `attendance.export`. One view rather than a quieter copy, so
// the two can never tell the same person two different things about their own month.
//
// THE PHONE'S QUEUED FILINGS (offline-mode design §3.7): the person's own regularizations still
// waiting in the send queue are drawn after the filed ones, each with its state in the queue
// (`useQueuedItems`); and `?resend=<id>` (`queue.editResend`, from the pending-sends sheet) opens
// the dialog on that refused item's form, under a new id.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import {
  refusalText,
  useQueuedItems,
  type QueueItem,
} from '../../../../platform/offline/send-queue/queue';
import { useAppSelector } from '../../../../store';
import { useCan } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { Button, EmptyState } from '../../../../shared/ui';
import { PlusIcon } from '../../../../shared/ui/icons';
import { LastUpdated } from '../../../../platform/offline/LastUpdated';
import { CorrectionsShortcut } from '../components/CorrectionsShortcut';
import { EmployeePeriodView, type PeriodState } from '../components/EmployeePeriodView';
import {
  RegularizationsTable,
  type QueuedRegularizationRow,
} from '../components/RegularizationsTable';
import {
  RegularizationDialog,
  type RegularizationResend,
} from '../components/RegularizationDialog';
import { REGULARIZATION_QUEUE_KIND } from '../../offline';
import { periodRange } from '../components/period';
import {
  cachedMyPeriods,
  myAttendancePeriodQuery,
  myAttendanceSummaryQuery,
  myRegularizationsQuery,
  useMyAttendancePeriod,
  useMyAttendanceSummary,
  useMyRegularizations,
  usePendingRegularizations,
} from '../api/attendance-queries';
import {
  MY_SUMMARY_KEY,
  useMyEmployeeSummary,
  useMyPhotoUrl,
} from '../../../../platform/home/home-api';

// No page size any more: `/days/employee-period` answers one entry per calendar DATE rather than a
// page of stored rows, so there is no page to size and no tail to lose.

/** A queued filing as the table draws it; null for a body that is not one (another build's). */
const queuedRow = (item: QueueItem, locale: Locale): QueuedRegularizationRow | null => {
  const body = item.body as Record<string, unknown> | null;
  const { workDate, proposedInAt, proposedOutAt, reason } = body ?? {};
  if (
    typeof workDate !== 'string' ||
    typeof proposedInAt !== 'string' ||
    typeof proposedOutAt !== 'string' ||
    typeof reason !== 'string'
  ) {
    return null;
  }
  return {
    id: item.id,
    workDate: workDate.slice(0, 10),
    state: item.state,
    createdAtDevice: item.createdAtDevice,
    proposedInAt,
    proposedOutAt,
    reason,
    message: item.lastError === null ? null : refusalText(item.lastError, locale),
  };
};

export const MyAttendancePage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const employeeId = me?.employeeId ?? null;
  const [period, setPeriod] = useState<PeriodState>(() => ({
    key: 'thisMonth',
    ...periodRange('thisMonth'),
  }));
  const [filing, setFiling] = useState<string | null>(null);
  // `queue.editResend`: the refused queued filing named in `?resend=`, while it is in the queue.
  const [searchParams, setSearchParams] = useSearchParams();
  const resendId = searchParams.get('resend');
  const queuedItems = useQueuedItems(REGULARIZATION_QUEUE_KIND);
  const queued = useMemo(
    () =>
      queuedItems.flatMap((item) => {
        const row = queuedRow(item, locale);
        return row === null ? [] : [row];
      }),
    [queuedItems, locale],
  );
  const resendItem =
    resendId === null ? null : (queuedItems.find((item) => item.id === resendId) ?? null);
  const resend: RegularizationResend | null =
    resendItem === null ? null : { itemId: resendItem.id, body: resendItem.body };
  const resendDay = resendItem === null ? null : (queuedRow(resendItem, locale)?.workDate ?? null);
  const closeResend = (): void => {
    setSearchParams(
      (params) => {
        params.delete('resend');
        return params;
      },
      { replace: true },
    );
  };

  // While the offline copy is open (offline-mode design §3.6), only the periods it holds can be
  // shown, under their cached keys: the one chosen when it is held, else the latest held.
  // `thisMonth` ends today, so today's is held only once a prefetch ran today. Signed in, nothing
  // changes.
  const offline = useAppSelector((state) => state.auth.status === 'offline');
  const queryClient = useQueryClient();
  const saved = offline ? cachedMyPeriods(queryClient) : null;
  const latestSaved = saved?.[0];
  const shown: PeriodState =
    saved === null ||
    latestSaved === undefined ||
    saved.some((range) => range.from === period.from && range.to === period.to)
      ? period
      : { key: 'custom', ...latestSaved };

  // One entry per calendar DATE of the period, not a page of stored rows — so a date with no row
  // is still drawn, and a period longer than one page no longer loses its tail.
  const dayFilters = useMemo(() => ({ from: shown.from, to: shown.to }), [shown.from, shown.to]);
  const days = useMyAttendancePeriod(dayFilters);
  const summary = useMyAttendanceSummary({ from: shown.from, to: shown.to });
  const regularizations = useMyRegularizations({ page: 1, pageSize: 25 });
  // Not the reader's own requests but their people's, for a manager with none of HR's keys.
  const waiting = usePendingRegularizations(employeeId !== null && !offline).data?.length ?? 0;
  // The caller's own card — the photo, the code and where they sit. The welcome page's endpoints,
  // own-scope like everything else here, and the card answers null rather than failing for a login
  // with no employee file. The photo too comes from `/me/photo`: `/:id/photo` asks for
  // `employee.view`, which an employee does not hold, so every visit was a 403 and an audited
  // `permissionDenied`.
  const card = useMyEmployeeSummary();
  const profile = card.data ?? null;
  const photo = useMyPhotoUrl();

  if (employeeId === null) {
    return (
      <PageContainer>
        <PageHeader title={t('attendance.my.title')} />
        <EmptyState
          title={t('attendance.my.noEmployee')}
          description={t('attendance.my.noEmployeeHint')}
        />
      </PageContainer>
    );
  }

  const fromLogin = `${me?.name.firstName[locale] ?? ''} ${me?.name.lastName[locale] ?? ''}`.trim();
  const fromCard =
    profile === null ? '' : locale === 'en' ? (profile.fullNameEn ?? profile.fullNameAr) : profile.fullNameAr;
  // The employee file first, the login's own name next, and the screen's title last. A name is
  // never allowed to come out empty here: this is the one screen that is ABOUT the person
  // reading it.
  const name = fromCard !== '' ? fromCard : fromLogin !== '' ? fromLogin : t('attendance.my.title');

  return (
    <PageContainer>
      <PageHeader
        title={t('attendance.my.title')}
        breadcrumbs={[{ label: t('attendance.module.title') }, { label: t('attendance.my.title') }]}
        actions={
          can('attendance.requestRegularization') ? (
            <Button
              size="sm"
              leftIcon={<PlusIcon className="h-4 w-4" />}
              onClick={() => setFiling(shown.to)}
            >
              {t('attendance.my.fileRegularization')}
            </Button>
          ) : undefined
        }
      />

      <CorrectionsShortcut waiting={waiting} />

      {/* Offline, when what is drawn was saved, and that reader scans may be missing since. */}
      {offline && (
        <LastUpdated
          queryKeys={[
            myAttendancePeriodQuery(dayFilters).queryKey,
            myAttendanceSummaryQuery(dayFilters).queryKey,
            myRegularizationsQuery({ page: 1, pageSize: 25 }).queryKey,
            MY_SUMMARY_KEY,
          ]}
          note={t('platform.offline.attendanceNote')}
        />
      )}

      {saved !== null && saved.length === 0 ? (
        <EmptyState title={t('platform.offline.notSaved')} />
      ) : (
        <EmployeePeriodView
          employeeId={employeeId}
          header={{
            name,
            code: profile?.code ?? '',
            photoUrl: photo.url,
            department: profile?.department?.[locale] ?? null,
            branch: profile?.branch?.[locale] ?? null,
            jobTitle: profile?.jobTitle?.[locale] ?? null,
          }}
          rows={days.data ?? []}
          summary={summary.data}
          loading={days.isLoading || summary.isLoading}
          error={summary.isError ? summary.error : days.isError ? days.error : undefined}
          period={shown}
          onPeriodChange={setPeriod}
          // Nobody decides their own attendance — the server refuses it (C7), and the screen does
          // not offer what the server would refuse.
          canDecide={false}
          savedPeriods={saved ?? undefined}
        />
      )}

      <section className="mt-6 space-y-2">
        <h3 className="text-sm font-semibold">{t('attendance.my.requests')}</h3>
        <RegularizationsTable
          rows={regularizations.data?.items ?? []}
          loading={regularizations.isLoading}
          error={regularizations.isError ? regularizations.error : undefined}
          onRetry={() => void regularizations.refetch()}
          empty={<EmptyState title={t('attendance.my.noRequests')} />}
          queued={queued}
        />
      </section>

      {resend !== null && resendDay !== null ? (
        <RegularizationDialog workDate={resendDay} resend={resend} onClose={closeResend} />
      ) : (
        filing !== null && (
          <RegularizationDialog workDate={filing} onClose={() => setFiling(null)} />
        )
      )}
    </PageContainer>
  );
};
