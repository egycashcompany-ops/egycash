// «المواعيد والمتابعات» — the only page of the module anything is typed on: the general manager's
// appointments for a day, and what they have asked somebody to do
// (docs/12-planning/executive-module-design.md §6).
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  EXECUTIVE_FOLLOW_UP_STATUSES,
  EXECUTIVE_FOLLOW_UP_VIEWS,
  addDaysYmd,
  cairoYmd,
  isYmd,
  type ExecutiveAppointmentDto,
  type ExecutiveFollowUpDto,
  type ExecutiveFollowUpStatus,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Can, useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Badge, type Tone } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { Pagination } from '../../../shared/ui/Pagination';
import { RowActions } from '../../../shared/ui/RowActions';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatCard } from '../../../shared/ui/StatCard';
import { Checkbox, Input, Select } from '../../../shared/ui/form';
import {
  AlertIcon,
  CalendarIcon,
  ChevronEndIcon,
  ChevronStartIcon,
  ClipboardIcon,
  EditIcon,
  PlusIcon,
  TrashIcon,
} from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useAppointments,
  useDeleteAppointment,
  useDeleteFollowUp,
  useDiarySummary,
  useFollowUpDepartments,
  useFollowUps,
  useSaveAppointment,
  useSaveFollowUp,
} from '../api/executive-queries';
import { AppointmentDialog, type AppointmentDraft } from '../components/AppointmentDialog';
import { ConfirmDeleteDialog } from '../components/ConfirmDeleteDialog';
import { FollowUpDialog, type FollowUpDraft } from '../components/FollowUpDialog';
import { appointmentTime } from '../lib/appointment-time';
import { patched, readPage } from '../lib/url-params';

/** Which follow-ups, and whose; the day opens on today every time. */
const REMEMBERED_FILTERS = ['view', 'department'] as const;
const PAGE_SIZE = 25;

const STATUS_TONE: Record<ExecutiveFollowUpStatus, Tone> = {
  notStarted: 'neutral',
  inProgress: 'info',
  done: 'success',
};

type Removing =
  | { kind: 'appointment'; row: ExecutiveAppointmentDto }
  | { kind: 'followUp'; row: ExecutiveFollowUpDto };

export const ExecutiveFollowUpsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const today = cairoYmd(new Date());
  const asked = sp.get('day') ?? '';
  const day = isYmd(asked) ? asked : today;
  const view = EXECUTIVE_FOLLOW_UP_VIEWS.find((key) => key === sp.get('view')) ?? 'open';
  const departmentId = sp.get('department') ?? '';
  const page = readPage(sp.get('page'));
  const patch = (next: Record<string, string>): void => setSp(patched(sp, next), { replace: true });
  const goTo = (next: string): void => patch({ day: next === today ? '' : next });

  const [appointment, setAppointment] = useState<AppointmentDraft | null>(null);
  const [draft, setDraft] = useState<FollowUpDraft | null>(null);
  const [removing, setRemoving] = useState<Removing | null>(null);

  const summary = useDiarySummary();
  const appointments = useAppointments(day);
  const departments = useFollowUpDepartments();
  const followUps = useFollowUps({
    page,
    pageSize: PAGE_SIZE,
    view,
    ...(departmentId === '' ? {} : { departmentIds: departmentId }),
  });
  const goToPage = (next: number): void => patch(next <= 1 ? {} : { page: String(next) });
  useBackToLastPage({
    page,
    rows: followUps.data?.items.length ?? 0,
    totalPages: followUps.data?.meta.totalPages ?? 1,
    settled: followUps.isSuccess && !followUps.isPlaceholderData,
    onPage: goToPage,
  });
  const saveAppointment = useSaveAppointment();
  const saveFollowUp = useSaveFollowUp();
  const deleteAppointment = useDeleteAppointment();
  const deleteFollowUp = useDeleteFollowUp();

  // The rows whose own change is on its way, until they come back with their new version. The
  // control keeps the keyboard's focus and takes no second change; the other rows stay open.
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  /** One field of a row, changed where it stands. */
  const change = async (
    id: string,
    write: () => Promise<unknown>,
    saved: string,
  ): Promise<void> => {
    if (saving.has(id)) return;
    setSaving((ids) => new Set([...ids, id]));
    try {
      await write();
      toast.success(saved);
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
    setSaving((ids) => new Set([...ids].filter((other) => other !== id)));
  };

  const confirmRemove = async (): Promise<void> => {
    if (removing === null) return;
    try {
      if (removing.kind === 'appointment') await deleteAppointment.mutateAsync(removing.row.id);
      else await deleteFollowUp.mutateAsync(removing.row.id);
      toast.success(t(`executive.${removing.kind}.deleted`));
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
    setRemoving(null);
  };

  const kpi = (count: number | undefined): { value?: string; loading: boolean } =>
    count === undefined
      ? { loading: !summary.isError }
      : { value: formatNumber(count, locale), loading: false };

  const statusLabel = (status: ExecutiveFollowUpStatus): string =>
    t(`executive.followUp.status.${status}`);

  const columns: Column<ExecutiveFollowUpDto>[] = [
    {
      key: 'title',
      header: t('executive.followUp.title'),
      className: 'max-w-md whitespace-normal font-medium text-slate-900 dark:text-white',
      render: (row) => row.title,
    },
    {
      key: 'department',
      header: t('executive.followUp.department'),
      render: (row) => (row.departmentName === null ? '—' : localized(row.departmentName, locale)),
    },
    {
      key: 'responsible',
      header: t('executive.followUp.responsible'),
      render: (row) => row.responsible ?? '—',
    },
    {
      key: 'dueOn',
      header: t('executive.followUp.dueOn'),
      render: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          {formatDate(row.dueOn, locale)}
          {row.daysLate > 0 && (
            <Badge tone="danger">
              {t('executive.followUp.late', { days: formatNumber(row.daysLate, locale) })}
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (row) =>
        can('executiveDiary.edit') ? (
          <div className="w-36">
            <Select
              aria-label={`${t('common.status')}: ${row.title}`}
              value={row.status}
              aria-busy={saving.has(row.id)}
              className={cn(saving.has(row.id) && 'opacity-60')}
              onChange={(e) => {
                const status = EXECUTIVE_FOLLOW_UP_STATUSES.find((s) => s === e.target.value);
                if (status === undefined) return;
                void change(
                  row.id,
                  () =>
                    saveFollowUp.mutateAsync({
                      id: row.id,
                      update: { status, version: row.version },
                    }),
                  t('executive.followUp.saved'),
                );
              }}
            >
              {EXECUTIVE_FOLLOW_UP_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </Select>
          </div>
        ) : (
          <Badge tone={STATUS_TONE[row.status]}>{statusLabel(row.status)}</Badge>
        ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (row) => (
        <RowActions always>
          <Can permission="executiveDiary.edit">
            <Button
              size="icon"
              variant="ghost"
              title={t('common.edit')}
              aria-label={`${t('common.edit')}: ${row.title}`}
              onClick={() => setDraft({ followUp: row })}
            >
              <EditIcon className="h-4 w-4" />
            </Button>
          </Can>
          <Can permission="executiveDiary.delete">
            <Button
              size="icon"
              variant="ghost-danger"
              title={t('common.delete')}
              aria-label={`${t('common.delete')}: ${row.title}`}
              onClick={() => setRemoving({ kind: 'followUp', row })}
            >
              <TrashIcon className="h-4 w-4" />
            </Button>
          </Can>
        </RowActions>
      ),
    },
  ];

  const rows = appointments.data?.items ?? [];

  return (
    <PageContainer>
      <PageHeader
        title={t('executive.nav.followUps')}
        actions={
          <Can permission="executiveDiary.create">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<PlusIcon className="h-4 w-4" />}
              onClick={() => setAppointment({ appointment: null, day })}
            >
              {t('executive.appointment.new')}
            </Button>
            <Button
              size="sm"
              leftIcon={<PlusIcon className="h-4 w-4" />}
              onClick={() => setDraft({ followUp: null, title: '', source: null })}
            >
              {t('executive.followUp.new')}
            </Button>
          </Can>
        }
      />
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label={t('executive.diary.appointmentsToday')}
            icon={CalendarIcon}
            tone="brand"
            {...kpi(summary.data?.appointmentsToday)}
            {...(summary.data === undefined
              ? {}
              : {
                  caption: t('executive.diary.doneToday', {
                    count: formatNumber(summary.data.appointmentsDoneToday, locale),
                  }),
                })}
          />
          <StatCard
            label={t('executive.diary.followUpsOpen')}
            icon={ClipboardIcon}
            tone="brand"
            active={view === 'open'}
            onClick={() => patch({ view: '' })}
            {...kpi(summary.data?.followUpsOpen)}
          />
          <StatCard
            label={t('executive.diary.followUpsLate')}
            icon={AlertIcon}
            tone={(summary.data?.followUpsLate ?? 0) > 0 ? 'danger' : 'neutral'}
            active={view === 'late'}
            onClick={() => patch({ view: 'late' })}
            {...kpi(summary.data?.followUpsLate)}
          />
        </div>

        <Card>
          <CardHeader
            title={t('executive.appointments.title')}
            description={formatDate(day, locale, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
            actions={
              <div className="flex items-center gap-2">
                <Button
                  size="icon"
                  variant="ghost"
                  title={t('executive.appointments.previousDay')}
                  aria-label={t('executive.appointments.previousDay')}
                  onClick={() => goTo(addDaysYmd(day, -1))}
                >
                  <ChevronStartIcon />
                </Button>
                <Input
                  type="date"
                  dir="ltr"
                  aria-label={t('executive.appointment.day')}
                  className="w-auto"
                  value={day}
                  onChange={(e) => goTo(isYmd(e.target.value) ? e.target.value : today)}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  title={t('executive.appointments.nextDay')}
                  aria-label={t('executive.appointments.nextDay')}
                  onClick={() => goTo(addDaysYmd(day, 1))}
                >
                  <ChevronEndIcon />
                </Button>
              </div>
            }
          />
          <CardBody>
            {appointments.isError && appointments.data === undefined ? (
              <ErrorState error={appointments.error} onRetry={() => void appointments.refetch()} />
            ) : appointments.data === undefined ? (
              <Skeleton className="h-24 w-full" />
            ) : rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {t('executive.appointments.none')}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((row) => (
                  <li
                    key={row.id}
                    data-appointment={row.id}
                    className="flex flex-wrap items-center gap-4 py-3 first:pt-0 last:pb-0"
                  >
                    <span className="w-20 shrink-0 font-semibold tabular-nums text-slate-900 dark:text-white">
                      {appointmentTime(row.time, locale)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          'text-sm font-medium',
                          row.done
                            ? 'text-slate-500 line-through dark:text-slate-400'
                            : 'text-slate-800 dark:text-slate-100',
                        )}
                      >
                        {row.title}
                      </p>
                      {row.detail !== null && row.detail !== '' && (
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {row.detail}
                        </p>
                      )}
                    </div>
                    {can('executiveDiary.edit') ? (
                      <Checkbox
                        label={t('executive.appointment.done')}
                        aria-label={`${t('executive.appointment.done')}: ${row.title}`}
                        checked={row.done}
                        aria-busy={saving.has(row.id)}
                        className={cn(saving.has(row.id) && 'opacity-60')}
                        onChange={(e) =>
                          void change(
                            row.id,
                            () =>
                              saveAppointment.mutateAsync({
                                id: row.id,
                                update: { done: e.target.checked, version: row.version },
                              }),
                            t('executive.appointment.saved'),
                          )
                        }
                      />
                    ) : (
                      row.done && <Badge tone="success">{t('executive.appointment.done')}</Badge>
                    )}
                    <RowActions always>
                      <Can permission="executiveDiary.edit">
                        <Button
                          size="icon"
                          variant="ghost"
                          title={t('common.edit')}
                          aria-label={`${t('common.edit')}: ${row.title}`}
                          onClick={() => setAppointment({ appointment: row })}
                        >
                          <EditIcon className="h-4 w-4" />
                        </Button>
                      </Can>
                      <Can permission="executiveDiary.delete">
                        <Button
                          size="icon"
                          variant="ghost-danger"
                          title={t('common.delete')}
                          aria-label={`${t('common.delete')}: ${row.title}`}
                          onClick={() => setRemoving({ kind: 'appointment', row })}
                        >
                          <TrashIcon className="h-4 w-4" />
                        </Button>
                      </Can>
                    </RowActions>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('executive.followUps.title')} />
          {/* Not beside the title: on a phone they would leave it no room. */}
          <div className="flex flex-wrap gap-2 px-5 py-3">
            <div className="w-36">
              <Select
                aria-label={t('executive.followUps.view')}
                value={view}
                onChange={(e) => patch({ view: e.target.value === 'open' ? '' : e.target.value })}
              >
                {EXECUTIVE_FOLLOW_UP_VIEWS.map((key) => (
                  <option key={key} value={key}>
                    {t(`executive.followUps.view.${key}`)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-44">
              <Select
                aria-label={t('executive.followUp.department')}
                value={departmentId}
                onChange={(e) => patch({ department: e.target.value })}
              >
                <option value="">{t('executive.filter.allDepartments')}</option>
                {(departments.data ?? []).map((department) => (
                  <option key={department.id} value={department.id}>
                    {localized(department.name, locale)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <DataTable
            columns={columns}
            rows={followUps.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={followUps.isPending}
            error={followUps.isError && followUps.data === undefined ? followUps.error : undefined}
            onRetry={() => void followUps.refetch()}
            empty={
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {t('executive.followUps.none')}
              </p>
            }
            embedded
          />
          {followUps.data !== undefined && followUps.data.meta.totalPages > 1 && (
            <div className="border-t border-slate-100 px-5 dark:border-slate-800">
              <Pagination meta={followUps.data.meta} onPageChange={goToPage} />
            </div>
          )}
        </Card>
      </div>

      <AppointmentDialog draft={appointment} onClose={() => setAppointment(null)} onSaved={goTo} />
      <FollowUpDialog draft={draft} onClose={() => setDraft(null)} />
      <ConfirmDeleteDialog
        open={removing !== null}
        title={t(
          removing?.kind === 'appointment'
            ? 'executive.appointment.deleteTitle'
            : 'executive.followUp.deleteTitle',
        )}
        body={removing?.row.title ?? ''}
        busy={deleteAppointment.isPending || deleteFollowUp.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
      />
    </PageContainer>
  );
};
