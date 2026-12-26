// The shared regularization table (the queue · My Attendance · the profile tab). The decision
// buttons live here, and they appear ONLY where the caller could actually decide: the manager
// step for a manager or a key-holder, the HR step for a key-holder — and never on the caller's
// own request (C7). The server re-checks every one of those, this only stops offering the
// impossible.
//
// THE PHONE'S QUEUED FILINGS (offline-mode design §3.7, `queued`): My Attendance alone passes
// them, the account's own forms still waiting in the send queue. They are drawn after the rows, as
// rows of their own, each marked with its state in the queue («بانتظار الإرسال» and the others),
// never with «قُدّم»: the server has not received them yet. HR's queue and the employee tab pass
// none, so they never show the HR user's own queue.
import { useState } from 'react';
import { type AttendanceRegularizationDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Button, DataTable, type Column } from '../../../../shared/ui';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { formatDate, formatDateTime } from '../../../../shared/lib/format';
import { RegularizationStatusBadge } from './AttendanceStatusBadge';
import { cairoTime } from './minutes';
import { useDecideRegularization } from '../api/attendance-queries';

/** Where a queued filing stands in the phone's send queue (`send-queue/queue.ts`). */
export type QueuedRegularizationState = 'waiting' | 'awaitingSignIn' | 'refused' | 'forbidden';

/** One filing still waiting in the phone's send queue, as the table draws it. */
export interface QueuedRegularizationRow {
  /** The queue item's id: the filing's `clientRequestId`. */
  id: string;
  /** `YYYY-MM-DD`. */
  workDate: string;
  state: QueuedRegularizationState;
  /** When the phone queued it, by its own clock: shown only to the person. */
  createdAtDevice: number;
  proposedInAt: string;
  proposedOutAt: string;
  reason: string;
  /** The server's own words, for a refused one. */
  message: string | null;
}

const QUEUED_STATE_KEYS: Record<QueuedRegularizationState, string> = {
  waiting: 'platform.offline.queue.waiting',
  awaitingSignIn: 'platform.offline.queue.awaitingSignIn',
  refused: 'platform.offline.queue.refused',
  forbidden: 'platform.offline.queue.forbidden',
};

/** A queued filing's state, in words: a refusal carries the server's message. */
const QueuedStateBadge = ({ row }: { row: QueuedRegularizationRow }): JSX.Element => {
  const t = useT();
  const refused = row.state === 'refused' || row.state === 'forbidden';
  return (
    <span
      data-queued-state={row.state}
      className={
        refused
          ? 'rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-800 dark:bg-red-950/60 dark:text-red-100'
          : 'rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-900 dark:bg-amber-950/60 dark:text-amber-100'
      }
    >
      {t(QUEUED_STATE_KEYS[row.state], { message: row.message ?? '' })}
    </span>
  );
};

/** The queued filings, drawn after the filed ones: the same columns, their own state. */
const QueuedRows = ({ rows }: { rows: readonly QueuedRegularizationRow[] }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const columns: Column<QueuedRegularizationRow>[] = [
    {
      key: 'workDate',
      header: t('attendance.reg.workDate'),
      render: (r) => (
        <span dir="ltr" className="text-xs">
          {formatDate(r.workDate, locale)}
        </span>
      ),
    },
    {
      key: 'proposed',
      header: t('attendance.reg.proposed'),
      render: (r) => (
        <span dir="ltr" className="text-xs">
          {cairoTime(r.proposedInAt, locale)} → {cairoTime(r.proposedOutAt, locale)}
        </span>
      ),
    },
    { key: 'reason', header: t('attendance.reg.reason'), render: (r) => r.reason },
    {
      key: 'status',
      header: t('attendance.reg.status'),
      render: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <QueuedStateBadge row={r} />
          <span dir="ltr" className="text-xs text-slate-500 dark:text-slate-400">
            {formatDateTime(new Date(r.createdAtDevice), locale)}
          </span>
        </span>
      ),
    },
  ];
  return (
    <div data-queued-regularizations="true">
      <DataTable columns={columns} rows={[...rows]} rowKey={(r) => r.id} loading={false} />
    </div>
  );
};

export const RegularizationsTable = ({
  rows,
  loading,
  error,
  onRetry,
  showEmployee = false,
  showDecisions = false,
  empty,
  queued,
}: {
  rows: AttendanceRegularizationDto[];
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  showEmployee?: boolean;
  /** The queue passes true; the self-service views never do. */
  showDecisions?: boolean;
  empty?: JSX.Element;
  /** My Attendance only: the account's own filings still waiting in the phone's send queue. */
  queued?: readonly QueuedRegularizationRow[];
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const decide = useDecideRegularization();
  const [acting, setActing] = useState<string | null>(null);

  const act = (row: AttendanceRegularizationDto, verdict: 'approve' | 'reject'): void => {
    setActing(row.id);
    decide.mutate(
      { id: row.id, body: { verdict, version: row.version } },
      {
        // Where it went: a manager's approval is not the last word. A refusal is said by the app.
        onSuccess: ({ status }) => toast.success(t(`attendance.reg.decided.${status}`)),
        onSettled: () => setActing(null),
      },
    );
  };

  const columns: Column<AttendanceRegularizationDto>[] = [
    ...(showEmployee
      ? [
          {
            key: 'employee',
            header: t('attendance.reg.employee'),
            render: (r: AttendanceRegularizationDto) => (
              <span>
                {r.employeeName ?? '—'}{' '}
                <span className="font-mono text-xs text-slate-500" dir="ltr">
                  {r.employeeCode ?? ''}
                </span>
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'workDate',
      header: t('attendance.reg.workDate'),
      render: (r) => (
        <span dir="ltr" className="text-xs">
          {formatDate(r.workDate, locale)}
        </span>
      ),
    },
    {
      key: 'proposed',
      header: t('attendance.reg.proposed'),
      render: (r) => (
        <span dir="ltr" className="text-xs">
          {cairoTime(r.proposedInAt, locale)} → {cairoTime(r.proposedOutAt, locale)}
        </span>
      ),
    },
    { key: 'reason', header: t('attendance.reg.reason'), render: (r) => r.reason },
    {
      key: 'status',
      header: t('attendance.reg.status'),
      render: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <RegularizationStatusBadge status={r.status} />
          {r.postFreeze && (
            <span
              className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              title={t('attendance.reg.postFreezeHint')}
            >
              {t('attendance.reg.postFreeze')}
            </span>
          )}
          {r.direct && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {t('attendance.reg.direct')}
            </span>
          )}
        </span>
      ),
    },
    ...(showDecisions
      ? [
          {
            key: 'decide',
            header: t('attendance.reg.decision'),
            render: (r: AttendanceRegularizationDto) =>
              r.status === 'pendingManager' || r.status === 'pendingHr' ? (
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    loading={acting === r.id && decide.isPending}
                    onClick={() => act(r, 'approve')}
                  >
                    {t('attendance.reg.approve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={acting === r.id && decide.isPending}
                    onClick={() => act(r, 'reject')}
                  >
                    {t('attendance.reg.reject')}
                  </Button>
                </span>
              ) : null,
          },
        ]
      : []),
  ];

  const waiting = queued ?? [];
  // With queued filings and nothing filed yet, the empty state would say there is no request.
  const filedShown =
    waiting.length === 0 || rows.length > 0 || loading === true || error !== undefined;
  return (
    <>
      {filedShown && (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          loading={loading ?? false}
          error={error}
          {...(onRetry === undefined ? {} : { onRetry })}
          {...(empty === undefined ? {} : { empty })}
        />
      )}
      {waiting.length > 0 && <QueuedRows rows={waiting} />}
    </>
  );
};
