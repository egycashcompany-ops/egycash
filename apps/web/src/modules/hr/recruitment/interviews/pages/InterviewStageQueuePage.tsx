// One interview stage's own page (RW11): its queue, its buckets, its counters, its actions.
// The stage is addressed by the route, so the flat stage menu opens a complete workspace rather
// than a filtered view of a shared list.
//
// Buckets are the stage's OWN status enum (I10) — there is no second vocabulary — and the counts
// come from the same aggregated endpoint the navigation badge reads, so a tab and its badge can
// never disagree.
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { type InterviewDecision, type InterviewDto, type InterviewStatus, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { readList, writeList } from '../../../../../shared/lib/list-param';
import { DataTable, type Column } from '../../../../../shared/ui/DataTable';
import { BulkActionBar } from '../../../../../shared/ui/BulkActionBar';
import { InterviewFilters, type InterviewFiltersState } from '../components/InterviewFilters';
import { useTableSelection } from '../../../../../shared/ui/useTableSelection';
import { Pagination } from '../../../../../shared/ui/Pagination';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Field, Input } from '../../../../../shared/ui/form';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import {
  formatBusinessDateTime,
  localized,
  toReaderNumeral,
} from '../../../../../shared/lib/format';
import { StageBuckets } from '../../shared/StageBuckets';
import { useRecruitmentStageCounts } from '../../counters/stage-counts-queries';
import { InterviewStatusBadge } from '../components/InterviewStatusBadge';
import { QuickDecideDialog } from '../components/QuickDecide';
import { LiftRejectionDialog } from '../../shared/LiftRejectionDialog';
import { CheckIcon, CloseIcon } from '../../../../../shared/ui/icons';
import {
  useBulkInterviews,
  useBulkStartInterviews,
  useInterviews,
  useInterviewStages,
  useStartInterview,
  useStartScheduledInterviewRow,
} from '../api/interview-queries';
import { useRememberedFilters } from '../../../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'al',
  'applicant',
  'branch',
  'il',
  'interviewer',
  'outcome',
  'q',
  'sf',
  'st',
  'status',
  'size',
] as const;

const DEFAULT_PAGE_SIZE = 25;

/** The buckets this stage's page offers, in workflow order. `waiting` is the queue itself. */
const BUCKETS: InterviewStatus[] = ['waiting', 'scheduled', 'inProgress', 'completed', 'cancelled'];
/** A decision-only stage (the second interview) has nothing to schedule or run: waiting → decided. */
const DECISION_BUCKETS: InterviewStatus[] = ['waiting', 'completed'];
const OPEN: InterviewStatus[] = ['waiting', 'scheduled', 'inProgress'];

/**
 * The row's two decisions, identical at both kinds of stage — the second interview decides from
 * `waiting`, the first from `inProgress` once the round has been started, and the press itself is
 * the same act either way (`quickDecide`, which closes the round through the same evaluate / skip
 * / decide the candidate's own page uses).
 */
const DecideButtons = ({
  onPick,
  t,
}: {
  onPick: (outcome: InterviewDecision) => void;
  t: (key: string) => string;
}): JSX.Element => (
  <span className="inline-flex items-center gap-2">
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPick('failed');
      }}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg border-2 border-rose-500 px-3.5 text-sm font-extrabold text-rose-600 transition hover:bg-rose-500 hover:text-white dark:text-rose-400 dark:hover:text-white"
    >
      <CloseIcon className="h-4 w-4" /> {t('interviews.eval.reject')}
    </button>
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPick('passed');
      }}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-700"
    >
      <CheckIcon className="h-4 w-4" /> {t('interviews.eval.approve')}
    </button>
  </span>
);

/** How a closed round reads in the queue it has left behind. */
const OutcomePill = ({
  outcome,
  t,
}: {
  outcome: 'passed' | 'failed';
  t: (key: string) => string;
}): JSX.Element => (
  <span
    className={
      outcome === 'passed'
        ? 'inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-sm font-extrabold text-white'
        : 'inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-sm font-extrabold text-white'
    }
  >
    {outcome === 'passed' ? <CheckIcon className="h-4 w-4" /> : <CloseIcon className="h-4 w-4" />}
    {outcome === 'passed' ? t('interviews.eval.approved') : t('interviews.eval.rejected')}
  </span>
);

/** The outcome, and the way to change a rejection: the second interview has no page to do it on. */
const DecidedCell = ({
  outcome,
  onEdit,
  t,
}: {
  outcome: 'passed' | 'failed';
  onEdit: () => void;
  t: (key: string) => string;
}): JSX.Element => (
  <span className="inline-flex items-center gap-2">
    <OutcomePill outcome={outcome} t={t} />
    {outcome === 'failed' && (
      <Can permission="interview.decide">
        <Button
          size="sm"
          variant="secondary"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          {t('interviews.actions.editDecision')}
        </Button>
      </Can>
    )}
  </span>
);

export const InterviewStageQueuePage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { stageId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const status = (sp.get('status') ?? 'waiting') as InterviewStatus;
  // The stage comes from the route and the status from the tab strip, so the bar omits both and
  // carries the rest. Every value round-trips through the URL: deep-linkable, refresh-safe.
  const filters: InterviewFiltersState = {
    status: [status],
    stageId: [stageId],
    outcome: readList(sp, 'outcome') as InterviewFiltersState['outcome'],
    applicantId: sp.get('applicant') ?? '',
    applicantLabel: sp.get('al') ?? '',
    search: sp.get('q') ?? '',
    interviewerId: sp.get('interviewer') ?? '',
    interviewerLabel: sp.get('il') ?? '',
    branchId: readList(sp, 'branch'),
    scheduledFrom: sp.get('sf') ?? '',
    scheduledTo: sp.get('st') ?? '',
  };
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };

  const { data: stages } = useInterviewStages();
  const stage = (stages ?? []).find((s) => s.id === stageId);
  const decisionOnly = stage?.mode === 'decisionOnly';
  const [quick, setQuick] = useState<{ outcome: InterviewDecision; rows: InterviewDto[] } | null>(null);
  const [lift, setLift] = useState<InterviewDto | null>(null);

  const { data: counts } = useRecruitmentStageCounts();
  const buckets =
    counts?.stages.find((s) => s.refId === stageId && s.kind === 'interview')?.buckets ?? {};

  const changeFilters = (nf: InterviewFiltersState): void =>
    patch({
      outcome: writeList(nf.outcome),
      applicant: nf.applicantId || null,
      al: nf.applicantLabel || null,
      q: nf.search || null,
      interviewer: nf.interviewerId || null,
      il: nf.interviewerLabel || null,
      branch: writeList(nf.branchId),
      sf: nf.scheduledFrom || null,
      st: nf.scheduledTo || null,
    });

  // Keyed on the whole query string, so every filter is part of the React Query key and two
  // different filter sets can never share a cache entry.
  const paramsKey = sp.toString();
  const params = useMemo(
    () => ({
      page,
      pageSize,
      stageId,
      status,
      outcome: filters.outcome,
      applicantId: filters.applicantId,
      search: filters.search,
      interviewerId: filters.interviewerId,
      branchId: filters.branchId,
      scheduledFrom: filters.scheduledFrom,
      scheduledTo: filters.scheduledTo,
      sortBy: 'scheduledAt',
      sortDir: 'asc' as const,
    }),
    [paramsKey, page, pageSize, stageId, status],
  );
  const { data, isLoading, isError, error, refetch } = useInterviews(params);
  const rows = data?.items ?? [];

  const rowIds = useMemo(() => rows.map((i) => i.id), [rows]);
  const selection = useTableSelection(rowIds);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const bulkStart = useBulkStartInterviews(() => selection.clear());
  const bulk = useBulkInterviews(() => {
    selection.clear();
    setCancelOpen(false);
    setReason('');
  });
  const cancellable = rows
    .filter((i) => selection.selectedIds.has(i.id) && (i.status === 'scheduled' || i.status === 'inProgress'))
    .map((i) => i.id);
  // "Start now" addresses APPLICANTS (RW12): the round may not exist yet, so the endpoint takes
  // the candidate and the stage, not an interview id.
  const startable = rows
    .filter((i) => selection.selectedIds.has(i.id) && (i.status === 'waiting' || i.status === 'scheduled'))
    .map((i) => i.applicantId);

  const decidableRows = rows.filter((i) => selection.selectedIds.has(i.id) && OPEN.includes(i.status));

  // RW12 — a single row's "Start now". A waiting row has no scheduled round yet, so it starts
  // through the candidate; a scheduled one just begins. Both are server-stamped with the actor
  // and the start time.
  const startNow = useStartInterview();
  const startScheduled = useStartScheduledInterviewRow();
  const [startingId, setStartingId] = useState<string | null>(null);
  /**
   * STARTING NO LONGER LEAVES THE PAGE. It used to open the round's own page, which took the
   * interviewer away from the queue they were working and made «start» and «decide» two screens
   * apart; the owner asked for the first interview to be run from the row the way the second one
   * is (2026-12-01). So the round is begun in place and decided by the two buttons the row then
   * shows. The candidate's file is still one press away — their name is a link.
   *
   * THE ROW DOES MOVE, and that is the queue working rather than a bug: a started round is no
   * longer `waiting`, so `writeListRow` drops it from this tab the moment the response lands,
   * exactly as a decided one leaves. We follow it to «In progress», where it is waiting with its
   * Approve and Reject — otherwise the press would appear to make the candidate vanish.
   */
  const startRow = async (row: InterviewDto): Promise<void> => {
    setStartingId(row.id);
    try {
      if (row.status === 'scheduled') {
        await startScheduled.mutateAsync({ id: row.id, version: row.version });
      } else {
        await startNow.mutateAsync({ applicantId: row.applicantId, stageId, interviewerIds: [] });
      }
      if (status !== 'inProgress') patch({ status: 'inProgress' });
    } catch {
      // surfaced globally
    } finally {
      setStartingId(null);
    }
  };

  const columns: Column<InterviewDto>[] = [
    {
      key: 'applicant',
      header: t('interviews.columns.applicant'),
      // THE ONE PLACE THE TWO STAGES DIFFER ON PURPOSE. At the first interview the name is the way
      // into the candidate's file — rate them, change the suggested job and branch, read the panel
      // and the history, or decide from there instead — so it is a real link and looks like one.
      // At a decision-only stage there is nothing behind it to open, so it stays plain text; the
      // second interview queue is deliberately left as it was.
      render: (i) =>
        decisionOnly ? (
          <span>{i.applicantName}</span>
        ) : (
          <Link
            to={`/interviews/${i.id}`}
            title={t('interviews.row.openFile')}
            className="cursor-pointer rounded font-semibold text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-brand-300"
          >
            {i.applicantName}
          </Link>
        ),
    },
    { key: 'status', header: t('interviews.columns.status'), render: (i) => <InterviewStatusBadge status={i.status} outcome={i.outcome} /> },
    {
      key: 'scheduledAt',
      header: t('interviews.columns.scheduled'),
      // The Cairo business calendar (R10) — a start time must read the same to every user.
      render: (i) => formatBusinessDateTime(i.scheduledAt, locale),
    },
    {
      key: 'panel',
      header: t('interviews.columns.panel'),
      align: 'center',
      render: (i) => toReaderNumeral(i.panel.length, locale),
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      render: (i) =>
        decisionOnly ? (
          // A decision-only round is decided from `waiting` — there is nothing to begin first.
          OPEN.includes(i.status) ? (
            <Can permission="interview.decide">
              <DecideButtons t={t} onPick={(outcome) => setQuick({ outcome, rows: [i] })} />
            </Can>
          ) : i.outcome === 'passed' || i.outcome === 'failed' ? (
            <DecidedCell outcome={i.outcome} onEdit={() => setLift(i)} t={t} />
          ) : null
        ) : i.status === 'waiting' || i.status === 'scheduled' ? (
          // Begin the round in the row. `interview.create` is what starting has always asked for.
          <Can permission="interview.create">
            <Button
              size="sm"
              variant="secondary"
              loading={startingId === i.id}
              onClick={(e) => {
                e.stopPropagation();
                void startRow(i);
              }}
            >
              {t('interviews.actions.start')}
            </Button>
          </Can>
        ) : i.status === 'inProgress' ? (
          // Started, not yet decided: the two buttons, behind the same grant the candidate's own
          // page asks for, so the table can never decide something the file would have refused.
          <Can permission="interview.decide">
            <DecideButtons t={t} onPick={(outcome) => setQuick({ outcome, rows: [i] })} />
          </Can>
        ) : i.outcome === 'passed' || i.outcome === 'failed' ? (
          <DecidedCell outcome={i.outcome} onEdit={() => setLift(i)} t={t} />
        ) : null,
    },
  ];

  if (stages === undefined) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title={stage === undefined ? t('recruitment.nav.interviews') : localized(stage.name, locale)}
        breadcrumbs={[
          { label: t('recruitment.title'), to: '/' },
          { label: t('recruitment.nav.interviews'), to: '/interviews' },
          { label: stage === undefined ? '' : localized(stage.name, locale) },
        ]}
      />

      <div className="space-y-4">
        <StageBuckets
          // Rounds are started, not scheduled: the «scheduled» tab only appears while older
          // scheduled rounds still exist, so they can be found and started.
          buckets={(decisionOnly ? DECISION_BUCKETS : BUCKETS)
            .filter((b) => b !== 'scheduled' || (buckets[b] ?? 0) > 0 || status === 'scheduled')
            .map((b) => ({ key: b, label: t(`interviews.status.${b}`), count: buckets[b] ?? 0 }))}
          active={status}
          onPick={(key) => patch({ status: key })}
        />

        <InterviewFilters value={filters} onChange={changeFilters} omit={['status', 'stage']} />


        <BulkActionBar count={selection.count} onClear={selection.clear}>
          {decisionOnly && (
            <Can permission="interview.decide">
              <Button
                size="sm"
                variant="danger"
                leftIcon={<CloseIcon className="h-4 w-4" />}
                disabled={decidableRows.length === 0}
                onClick={() => setQuick({ outcome: 'failed', rows: decidableRows })}
              >
                {t('interviews.quick.rejectSelected', { n: decidableRows.length })}
              </Button>
              <Button
                size="sm"
                leftIcon={<CheckIcon className="h-4 w-4" />}
                disabled={decidableRows.length === 0}
                onClick={() => setQuick({ outcome: 'passed', rows: decidableRows })}
              >
                {t('interviews.quick.approveSelected', { n: decidableRows.length })}
              </Button>
            </Can>
          )}
          {!decisionOnly && (<>
          {/* RW12 — start the round NOW for everyone still waiting at this stage. */}
          <Can permission="interview.create">
            <Button
              size="sm"
              loading={bulkStart.isPending}
              disabled={startable.length === 0}
              onClick={() =>
                void bulkStart.mutateAsync({ applicantIds: startable, stageId })
              }
            >
              {t('interviews.actions.startSelected')}
            </Button>
          </Can>
          <Can permission="interview.cancel">
            <Button
              size="sm"
              variant="danger"
              disabled={cancellable.length === 0}
              onClick={() => setCancelOpen(true)}
            >
              {t('interviews.actions.cancelSelected')}
            </Button>
          </Can>
          </>)}
        </BulkActionBar>

        <div className="rounded-2xl border border-brand-100 bg-gradient-to-r from-brand-50 to-white px-4 py-3 text-sm text-slate-600 dark:border-brand-900 dark:from-brand-950/40 dark:to-slate-900 dark:text-slate-300">
          {t(decisionOnly ? 'interviews.quick.queueHint' : 'interviews.row.hint')}
        </div>

        <DataTable
          selection={selection}
          columns={columns}
          rows={rows}
          rowKey={(i) => i.id}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          // NO ROW CLICK AT EITHER STAGE. The second interview never had one — it is decided in
          // the row and has no page to open. The first interview used to navigate from anywhere in
          // the row, which is why «start» felt like it threw you out of the queue, and it also put
          // a navigation under the buttons that now decide the round. The name is the way in, and
          // it is the only thing in the row that looks like a link because it is the only one.
        />
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) }, false)}
            onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
          />
        )}
      </div>

      {quick !== null && (
        <QuickDecideDialog
          outcome={quick.outcome}
          applicantIds={quick.rows.map((r) => r.applicantId)}
          stageId={stageId}
          names={quick.rows.map((r) => r.applicantName)}
          // At the first interview this way of closing the round stores no rating, so the confirm
          // says so — the full page is where a rating is given, and the name opens it.
          withoutRating={!decisionOnly}
          onClose={() => setQuick(null)}
          onDone={() => selection.clear()}
        />
      )}
      {lift !== null && (
        <LiftRejectionDialog
          applicantId={lift.applicantId}
          applicantName={lift.applicantName}
          rejection={{
            kind: 'interview',
            recordId: lift.id,
            version: lift.version,
            name: lift.stageName,
          }}
          onClose={() => setLift(null)}
        />
      )}

      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={t('interviews.actions.cancelSelected')}
        description={t('bulk.reason.required')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={bulk.isPending}
              disabled={reason.trim() === ''}
              onClick={() =>
                void bulk.mutateAsync({ action: 'cancel', ids: cancellable, reason: reason.trim() })
              }
            >
              {t('interviews.actions.cancelSelected')}
            </Button>
          </>
        }
      >
        <Field label={t('bulk.reason.title')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Dialog>
    </PageContainer>
  );
};
