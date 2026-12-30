// The employment history — the applied/scheduled Personnel Actions, newest first (the action
// log IS the history; the profile shows the current snapshot). Scheduled actions can be
// cancelled before they apply (append-only). Salary-bearing entries arrive redacted for
// callers without employee.viewCompensation (`redacted`).
import { type EmployeeActionDto, type EmployeeDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Can } from '../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../store';
import { DataTable, type Column } from '../../../../../shared/ui/DataTable';
import { StatusBadge, type Tone } from '../../../../../shared/ui/Badge';
import { Button } from '../../../../../shared/ui/Button';
import { formatDate, localized } from '../../../../../shared/lib/format';
import { useBranchNames } from '../../../../organization/shared/references';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { useCancelEmployeeAction, useEmployeeActions } from '../api/employee-queries';
import { reportsOutcome } from '../lib/reports-outcome';

/** Changes the history spells out as «from ← to», by the label of the field they move. */
const BRANCH_FIELDS: Record<string, string> = {
  branchId: 'employees.columns.branch',
  operatingBranchId: 'employees.columns.operatingBranch',
};

const DATE_FIELDS: Record<string, string> = {
  hiredAt: 'employees.columns.hired',
  'employment.startDate': 'offers.form.startDate',
  'probation.endDate': 'employees.probation.end',
  'exit.effectiveDate': 'employees.actions.exit.lastDay',
};

const STATUS_TONE: Record<EmployeeActionDto['status'], Tone> = {
  scheduled: 'info',
  applied: 'success',
  cancelled: 'neutral',
  failed: 'danger',
  pendingApproval: 'warning',
};

export const ActionHistory = ({ employee }: { employee: EmployeeDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, isLoading, isError, error, refetch } = useEmployeeActions(employee.id, {
    page: 1,
    pageSize: 50,
  });
  const cancel = useCancelEmployeeAction(employee.id);
  // Closed branches included: a move into a branch since closed still happened.
  const { data: branchNames = [] } = useBranchNames();
  const branchName = (id: unknown): string => {
    const branch = branchNames.find((b) => b.id === String(id));
    return branch === undefined ? '—' : localized(branch.name, locale);
  };

  const reportsLine = (action: EmployeeActionDto): JSX.Element | null => {
    const outcome = reportsOutcome(action.changes);
    if (outcome === null) return null;
    return (
      <span className="block text-xs text-slate-500">
        {t(outcome.key, { n: outcome.count, code: outcome.code })}
      </span>
    );
  };

  const onCancel = async (action: EmployeeActionDto): Promise<void> => {
    try {
      await cancel.mutateAsync({ actionId: action.id, body: { version: employee.version } });
      toast.success(t('employees.actions.cancelled'));
    } catch {
      // surfaced globally
    }
  };

  const columns: Column<EmployeeActionDto>[] = [
    {
      key: 'seq',
      header: '#',
      render: (a) => <span className="font-mono text-xs text-slate-400">{a.seq}</span>,
    },
    {
      key: 'type',
      header: t('employees.history.type'),
      render: (a) => (
        <span>
          {t(`employees.actionType.${a.type}`)}
          {a.redacted && (
            <span className="ms-2 text-xs text-slate-400">{t('employees.compensation.hidden')}</span>
          )}
          {a.changes
            .filter((c) => BRANCH_FIELDS[c.field] !== undefined && c.from !== null)
            .map((c) => (
              <span key={c.field} className="block text-xs text-slate-500">
                {t('employees.history.change', {
                  label: t(BRANCH_FIELDS[c.field] ?? ''),
                  from: branchName(c.from),
                  to: branchName(c.to),
                })}
              </span>
            ))}
          {a.changes
            .filter((c) => DATE_FIELDS[c.field] !== undefined && c.from !== null)
            .map((c) => (
              <span key={c.field} className="block text-xs text-slate-500">
                {t('employees.history.change', {
                  label: t(DATE_FIELDS[c.field] ?? ''),
                  from: formatDate(String(c.from), locale),
                  to: formatDate(String(c.to), locale),
                })}
              </span>
            ))}
          {a.type === 'exitCorrection' &&
            a.changes
              .filter((c) => c.field === 'exit.type' || c.field === 'exit.reason')
              .map((c) => {
                const said = (value: unknown): string =>
                  value === null
                    ? '—'
                    : c.field === 'exit.type'
                      ? t(`employees.exitType.${String(value)}`)
                      : String(value);
                return (
                  <span key={c.field} className="block text-xs text-slate-500">
                    {t('employees.history.change', {
                      label: t(
                        c.field === 'exit.type'
                          ? 'employees.actions.exit.type'
                          : 'employees.actions.reason',
                      ),
                      from: said(c.from),
                      to: said(c.to),
                    })}
                  </span>
                );
              })}
          {reportsLine(a)}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('employees.history.status'),
      render: (a) => <StatusBadge tone={STATUS_TONE[a.status]} label={t(`employees.actionStatus.${a.status}`)} />,
    },
    {
      key: 'effectiveDate',
      header: t('employees.actions.effectiveDate'),
      render: (a) => formatDate(a.effectiveDate, locale),
    },
    {
      key: 'reason',
      header: t('employees.actions.reason'),
      render: (a) => <span className="text-xs text-slate-500">{a.reason ?? a.failureReason ?? '—'}</span>,
    },
    // HR3-C — that a document backs this action is a fact about the record, so the history says
    // so. Reaching the bytes is a Files-service concern and is not offered here.
    {
      key: 'attachment',
      header: t('employees.actions.attachment'),
      render: (a) => (
        <span className="text-xs text-slate-500">
          {a.attachmentFileId === null ? '—' : t('employees.actions.attachmentPresent')}
        </span>
      ),
    },
    {
      key: 'cancel',
      header: '',
      render: (a) =>
        a.status === 'scheduled' ? (
          <Can permission="employee.manageActions">
            <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={() => void onCancel(a)}>
              {t('common.cancel')}
            </Button>
          </Can>
        ) : null,
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={data?.items ?? []}
      rowKey={(a) => a.id}
      loading={isLoading}
      error={isError ? error : undefined}
      onRetry={() => void refetch()}
    />
  );
};
