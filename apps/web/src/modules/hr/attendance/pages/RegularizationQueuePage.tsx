// The regularization queue (AT-6, §7) — the Leave approvals-inbox shape, deliberately: a worklist
// tab fed by `/pending-decisions` (my direct reports' MANAGER step, plus the HR step within my
// scope), and an "all" tab fed by the scoped list. Approving at the manager step advances to
// pendingHr, never to approved; the server enforces that, and no button here can bypass it.
//
// THE WORKLIST IS ANYBODY'S, as Leave's is: a direct manager decides by relationship and holds no key.
// Every other tab asks a question of the company, and is shown to whoever holds the key its read asks for.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type AttendanceRegularizationStatus } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useCan } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { Button, EmptyState, Pagination } from '../../../../shared/ui';
import { FilterBar } from '../../../../shared/ui/FilterBar';
import { Input } from '../../../../shared/ui/form';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { readList, writeList } from '../../../../shared/lib/list-param';
import { RegularizationsTable } from '../components/RegularizationsTable';
import { DecisionsTable } from '../components/DecisionsTable';
import { DecisionSignals } from '../components/DecisionSignals';
import { downloadDecisionsExport } from '../api/attendance-api';
import {
  useAttendanceDecisions,
  useAttendanceDecisionSignals,
  usePendingRegularizations,
  useRegularizations,
} from '../api/attendance-queries';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';

/**
 * Remembered across visits: this screen's filters. `page` is derived, never kept.
 *
 * The change log's window (`from`/`to`, stage 4) is remembered too — a reviewer who narrowed to
 * last month and came back to the screen should find last month, not silently be shown the last
 * thirty days under a heading that does not say which.
 */
const REMEMBERED_FILTERS = ['status', 'from', 'to'] as const;

const TABS = ['queue', 'all', 'postFreeze', 'decisions', 'changes'] as const;
type Tab = (typeof TABS)[number];

/** The key each tab's own read asks for; the worklist asks for none. */
const TAB_KEY: Record<Tab, string | null> = {
  queue: null,
  all: 'attendance.decideRegularization',
  postFreeze: 'attendance.decideRegularization',
  decisions: 'attendance.decideApprove',
  changes: 'attendance.decideApprove',
};

const isTab = (value: string | null): value is Tab => TABS.includes(value as Tab);

const STATUSES: AttendanceRegularizationStatus[] = [
  'pendingManager',
  'pendingHr',
  'approved',
  'rejected',
  'cancelled',
];

export const RegularizationQueuePage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  // The filters live in the URL so the screen is shareable and survives a reload — and so the
  // remembered-filters hook has something to remember. Written with `replace`, because narrowing a
  // list is a view of this screen rather than a place to go Back to.
  //
  // The tab is in the URL too, and is the SCOPE rather than a filter: each tab asks a different question, so `status` belongs to the tab it was set on.
  // Held locally it would reset to the default on every visit while the filters came back, so a
  // reader would return to a tab wearing another tab's narrowing, with no control to clear it.
  const [sp, setSp] = useSearchParams();
  const tabParam = sp.get('tab');
  const tabs = TABS.filter((key) => {
    const permission = TAB_KEY[key];
    return permission === null || can(permission);
  });
  const tab: Tab = isTab(tabParam) && tabs.includes(tabParam) ? tabParam : 'queue';
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS, '', tab);
  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };

  const setTab = (value: Tab): void => patch({ tab: value === 'queue' ? null : value });
  // «هنخلي كل الفلترز multi»: several statuses, ORed; a value the vocabulary lacks (an old link) is dropped.
  const statuses = readList(sp, 'status').filter((s): s is AttendanceRegularizationStatus =>
    (STATUSES as readonly string[]).includes(s),
  );
  // The review window, in the URL like every other filter here. Defaults to the last thirty days:
  // long enough to show a pattern, short enough that the aggregate stays cheap.
  const today = new Date();
  const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
  const changesTo = sp.get('to') ?? isoDay(today);
  const changesFrom = sp.get('from') ?? isoDay(new Date(today.getTime() - 29 * 86_400_000));
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const setPage = (next: number): void => patch({ page: next <= 1 ? null : String(next) }, false);

  const pending = usePendingRegularizations();
  const all = useRegularizations(
    { page, pageSize: 25, ...(statuses.length === 0 ? {} : { status: statuses }) },
    tab === 'all',
  );
  /**
   * The post-freeze corrections (P-HR-08).
   *
   * These are approved requests whose day was already frozen, so the row did NOT move and the
   * month was already paid. The stamp has existed since AT-5 and nothing could list it — which
   * made the one case that needs a human the one case nobody could see. This tab is that list.
   */
  const corrections = useRegularizations(
    { page, pageSize: 25, postFreeze: 'true' },
    tab === 'postFreeze',
  );
  /**
   * Manager day decisions awaiting HR (stage 3) — the OLD-DAY path. A manager decided a day far
   * enough back that somebody else looks before it takes effect, so this is the list of days
   * waiting on that second pair of eyes. It shares this screen rather than opening another,
   * because it is the same job: a queue of attendance corrections somebody must clear.
   */
  const decisions = useAttendanceDecisions(
    { page, pageSize: 25, status: ['pendingHr'] },
    tab === 'decisions',
  );

  /**
   * «سجل التغييرات» (stage 4 §4) — the HISTORY, which is a different question from the queue above
   * it. The queue asks "what needs me now"; this asks "what has been changed, by whom, and how
   * often against the devices". It shares this screen because it is the same job and the same
   * reader, and it rides `attendance.decideApprove` — HR's key — rather than inventing a grant
   * nobody has been given yet.
   */
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const changesWindow = { from: changesFrom, to: changesTo };
  const changes = useAttendanceDecisions(
    { page, pageSize: 25, ...changesWindow },
    tab === 'changes',
  );
  const signals = useAttendanceDecisionSignals(
    changesWindow,
    tab === 'changes',
  );

  const runChangesExport = (): void => {
    setExporting(true);
    setExportError(null);
    downloadDecisionsExport(changesWindow)
      .catch((error: unknown) => setExportError(error instanceof Error ? error.message : String(error)))
      .finally(() => setExporting(false));
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('attendance.queue.title')}
        breadcrumbs={[
          { label: t('attendance.module.title') },
          { label: t('attendance.queue.title') },
        ]}
      />

      {/* One tab is no choice: a manager sees the list alone. */}
      {tabs.length > 1 && (
        <div
          className="mb-4 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
          role="tablist"
        >
          {tabs.map((key) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`rounded-t-lg px-4 py-2 text-sm ${
                tab === key
                  ? 'border-b-2 border-brand-600 font-semibold text-brand-700 dark:text-brand-300'
                  : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              {t(`attendance.queue.tab.${key}`)}
            </button>
          ))}
        </div>
      )}

      {tab === 'queue' ? (
        <RegularizationsTable
          rows={pending.data ?? []}
          loading={pending.isLoading}
          error={pending.isError ? pending.error : undefined}
          onRetry={() => void pending.refetch()}
          showEmployee
          showDecisions
          empty={<EmptyState title={t('attendance.queue.empty')} />}
        />
      ) : tab === 'postFreeze' ? (
        <div className="space-y-4">
          {/*
            Said out loud, because the screen must not imply an action it does not have. The day
            is frozen and the month is paid; there is no button here that could change either.
            What a correction is WORTH is not derivable from anything in this system — see the
            P-HR-08 design note — so the forward payment stays a decision somebody records by hand
            as a payroll adjustment in a later, open month.
          */}
          <p
            role="note"
            className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {t('attendance.queue.postFreezeHint')}
          </p>
          <RegularizationsTable
            rows={corrections.data?.items ?? []}
            loading={corrections.isLoading}
            error={corrections.isError ? corrections.error : undefined}
            onRetry={() => void corrections.refetch()}
            showEmployee
            showDecisions
            empty={<EmptyState title={t('attendance.queue.emptyPostFreeze')} />}
          />
          {corrections.data !== undefined && (
            <Pagination meta={corrections.data.meta} onPageChange={setPage} />
          )}
        </div>
      ) : tab === 'changes' ? (
        <div className="space-y-4">
          <DecisionSignals data={signals.data} />
          <FilterBar
            onClear={() => patch({ from: null, to: null })}
            hasActiveFilters={sp.get('from') !== null || sp.get('to') !== null}
          >
            <label className="flex items-center gap-1.5 text-sm text-slate-500">
              <span className="hidden whitespace-nowrap sm:inline">{t('attendance.changes.from')}</span>
              <Input
                type="date"
                value={changesFrom}
                onChange={(e) => patch({ from: e.target.value })}
                aria-label={t('attendance.changes.from')}
                dir="ltr"
                className="w-auto"
              />
            </label>
            <label className="flex items-center gap-1.5 text-sm text-slate-500">
              <span className="hidden whitespace-nowrap sm:inline">{t('attendance.changes.to')}</span>
              <Input
                type="date"
                value={changesTo}
                onChange={(e) => patch({ to: e.target.value })}
                aria-label={t('attendance.changes.to')}
                dir="ltr"
                className="w-auto"
              />
            </label>
            {can('attendance.export') && (
              <Button size="sm" variant="secondary" loading={exporting} onClick={runChangesExport}>
                {t('attendance.daily.export')}
              </Button>
            )}
          </FilterBar>
          {exportError !== null && (
            <p role="alert" className="text-sm text-red-600">
              {exportError}
            </p>
          )}
          <DecisionsTable
            rows={changes.data?.items ?? []}
            loading={changes.isLoading}
            error={changes.isError ? changes.error : undefined}
            onRetry={() => void changes.refetch()}
            canApprove={false}
            canRevoke={can('attendance.decide')}
            showDecidedBy
            empty={<EmptyState title={t('attendance.changes.empty')} />}
          />
          {changes.data !== undefined && (
            <Pagination meta={changes.data.meta} onPageChange={setPage} />
          )}
        </div>
      ) : tab === 'decisions' ? (
        <div className="space-y-4">
          <DecisionsTable
            rows={decisions.data?.items ?? []}
            loading={decisions.isLoading}
            error={decisions.isError ? decisions.error : undefined}
            onRetry={() => void decisions.refetch()}
            canApprove={can('attendance.decideApprove')}
            canRevoke={can('attendance.decide')}
            empty={<EmptyState title={t('attendance.decision.queueEmpty')} />}
          />
          {decisions.data !== undefined && (
            <Pagination meta={decisions.data.meta} onPageChange={setPage} />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* The shared filter bar: the status as wide as its name, several picks at once. */}
          <FilterBar onClear={() => patch({ status: null })} hasActiveFilters={statuses.length > 0}>
            <MultiSelect
              label={t('attendance.reg.status')}
              value={statuses}
              onChange={(next) => patch({ status: writeList(next) })}
              options={STATUSES.map((value) => ({ value, label: t(`attendance.regStatus.${value}`) }))}
            />
          </FilterBar>
          <RegularizationsTable
            rows={all.data?.items ?? []}
            loading={all.isLoading}
            error={all.isError ? all.error : undefined}
            onRetry={() => void all.refetch()}
            showEmployee
            showDecisions
            empty={<EmptyState title={t('attendance.queue.emptyAll')} />}
          />
          {all.data !== undefined && <Pagination meta={all.data.meta} onPageChange={setPage} />}
        </div>
      )}
    </PageContainer>
  );
};
