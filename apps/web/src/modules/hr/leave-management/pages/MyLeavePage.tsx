// My Leave — the self-service home (frozen design §11): balance cards, my requests, and the
// request wizard. Requires a login linked to an employee record; HR users without one see the
// guidance note instead.
//
// While the offline copy is open (offline-mode design §3.6) it shows the balances the copy holds,
// with when they were saved. The request list is not in the copy: it is scoped by `leave.view`, so
// a manager's holds other people's requests. It is neither drawn nor asked for, and the request
// button is disabled with `leaveNeedsConnection` under it: a leave request is never queued (§3.7).
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { cn } from '../../../../shared/lib/cn';
import { useCan } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { Button, EmptyState } from '../../../../shared/ui';
import { CalendarIcon, PlusIcon } from '../../../../shared/ui/icons';
import { LastUpdated } from '../../../../platform/offline/LastUpdated';
import {
  employeeLeaveBalancesQuery,
  useLeaveRequests,
  useMyLeavePlan,
} from '../api/leave-queries';
import { BalanceCards } from '../components/BalanceCards';
import { RequestsTable } from '../components/RequestsTable';
import { RequestLeaveDialog } from '../components/RequestLeaveDialog';
import { LeavePlanDialog } from '../components/LeavePlanDialog';

const Shortcut = ({ to, label }: { to: string; label: string }): JSX.Element => (
  <Link
    to={to}
    className="rounded-full border border-slate-200 px-3 py-1 text-sm text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
  >
    {label}
  </Link>
);

export const MyLeavePage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const employeeId = useAppSelector((state) => state.auth.me?.employeeId ?? null);
  const offline = useAppSelector((state) => state.auth.status === 'offline');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [planning, setPlanning] = useState(false);
  const mayPlan = employeeId !== null && !offline && can('leave.request');
  const plan = useMyLeavePlan(mayPlan).data;
  const params = useMemo(() => ({ page: 1, pageSize: 50, sortBy: 'createdAt', sortDir: 'desc' }), []);
  const { data, isLoading, isError, error, refetch } = useLeaveRequests(params, !offline);
  const requestButton = (
    <Button
      size="sm"
      leftIcon={<PlusIcon className="h-4 w-4" />}
      onClick={() => setDialogOpen(true)}
      disabled={offline}
    >
      {t('leave.actions.request')}
    </Button>
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('leave.my.title')}
        breadcrumbs={[{ label: t('leave.module.title') }, { label: t('leave.my.title') }]}
        actions={
          employeeId === null ? undefined : offline ? (
            <div className="flex flex-col items-end gap-1">
              {requestButton}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('platform.offline.leaveNeedsConnection')}
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {requestButton}
              {mayPlan && (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<CalendarIcon className="h-4 w-4" />}
                  onClick={() => setPlanning(true)}
                >
                  {t('leave.plan.open')}
                </Button>
              )}
            </div>
          )
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Shortcut to="/leave/approvals" label={t('leave.approvals.title')} />
        <Shortcut to="/leave/plans" label={t('leave.plans.title')} />
        {can('leave.view') && <Shortcut to="/leave/calendar" label={t('leave.calendar.title')} />}
        {can('leave.view') && <Shortcut to="/leave/requests" label={t('leave.all.title')} />}
        {can('leave.manageTypes') && <Shortcut to="/leave/types" label={t('leave.types.title')} />}
        {can('workCalendar.manage') && <Shortcut to="/leave/holidays" label={t('leave.holidays.title')} />}
      </div>
      {employeeId === null ? (
        <EmptyState title={t('leave.my.noEmployee')} description={t('leave.my.noEmployeeHint')} />
      ) : (
        <div className="space-y-6">
          {offline && (
            <LastUpdated queryKeys={[employeeLeaveBalancesQuery(employeeId).queryKey]} />
          )}
          <BalanceCards
            employeeId={employeeId}
            note={(b) =>
              b.typeCode === 'ANNUAL' && plan !== undefined && plan.dates.length > 0 ? (
                <p
                  className={cn(
                    'mt-2 border-t border-slate-100 pt-2 text-xs dark:border-slate-800',
                    plan.dates.length > b.available
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-brand-700 dark:text-brand-300',
                  )}
                >
                  {t('leave.plan.card', {
                    days: plan.dates.length,
                    left: b.available - plan.dates.length,
                  })}
                </p>
              ) : null
            }
          />
          {!offline && (
            <RequestsTable
              rows={data?.items ?? []}
              loading={isLoading}
              error={isError ? error : undefined}
              onRetry={() => void refetch()}
              empty={<EmptyState title={t('leave.my.empty')} />}
            />
          )}
          {planning && <LeavePlanDialog onClose={() => setPlanning(false)} />}
          <RequestLeaveDialog open={dialogOpen} onClose={() => setDialogOpen(false)} employeeId={employeeId} />
        </div>
      )}
    </PageContainer>
  );
};
