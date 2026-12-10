// `/it/fingerprint-machines/leavers` — «فحص من انتهت خدمتهم»: who is still registered on the
// fingerprint machines and no longer works here.
//
// The owner's own description of it (2026-12-08): «a page where I run the leavers check myself any
// time, review the people it finds, remove them from the fingerprint machines with one click, and
// an automatic mode I can switch on or off».
//
// A PAGE OF ITS OWN, not a seventh tab on the console: it is a different job from watching the
// network — it has its own sections, its own queue and its own history — and the console is
// already a dense screen. It keeps the console's «Signal» look and is reached by a link in its
// hero, so it reads as the same product one door along.
//
// THE PROGRESS IS LIVE WITHOUT RE-READING THE LIST. The check is computed once, when asked, and
// left exactly as it was read — a list that re-sorted itself under somebody ticking rows is the
// one way this screen could delete the wrong person. The QUEUE is followed every two seconds
// instead, and overlaid on the rows by key, so «saving the fingerprints → sent → done» moves on
// each row while the rows themselves stay where they were put.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IT_FP_MANAGE,
  IT_FP_VIEW,
  type ItFpLeaverGroup,
  type ItFpLeaverRowDto,
  type ItFpRemovalDto,
  type ItFpSweepReportDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { saveBlob } from '../../../shared/lib/api-client';
import { formatDateTime, formatNumber } from '../../../shared/lib/format';
import { xlsxFilename } from '../../../shared/lib/xlsx-writer';
import { AlertIcon, HistoryIcon } from '../../../shared/ui/icons';
import { FpStyles, FpTabs, SyncIcon, panelId, tabId } from '../components/fp-ui';
import { FpsButton, SignalStyles } from '../components/fp-signal';
import {
  ConfirmDropBackup,
  ConfirmRemove,
  DryRunReport,
  EMPTY_FILTERS,
  LeaverCards,
  LeaverFilters,
  LeaverTable,
  MachineStrip,
  PolicyDialog,
  PolicyStrip,
  RemovalTable,
  matchesFilters,
  type LeaverFilterState,
} from '../components/fp-leavers';
import { leaversBook } from '../lib/fp-leavers-xlsx';
import {
  useApproveRemoval,
  useDeleteRemovalBackup,
  useDryRun,
  useLeaversCheck,
  useRemovals,
  useRemoveLeavers,
  useRestoreRemoval,
  useRetryRemoval,
  useSetPolicy,
  useSkipRemoval,
} from '../api/fingerprint-leavers-api';
import { useFleetCommand, usePresses } from '../api/fingerprint-fleet-api';
import { errorText, toastFailure } from './FingerprintMachinesPage';

type Tab = ItFpLeaverGroup | 'pending' | 'history';
const NO_ROWS: ItFpLeaverRowDto[] = [];
const NO_REMOVALS: ItFpRemovalDto[] = [];

export const FingerprintLeaversPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const canManage = can(IT_FP_MANAGE);
  // The check runs on arrival and on every press of «Check now» — never from a saved list, and
  // never on a timer behind the reader's back.
  const check = useLeaversCheck(can(IT_FP_VIEW));
  const removals = useRemovals();
  const remove = useRemoveLeavers();
  const retry = useRetryRemoval();
  const skip = useSkipRemoval();
  const approve = useApproveRemoval();
  const restore = useRestoreRemoval();
  const dropBackup = useDeleteRemovalBackup();
  const setPolicy = useSetPolicy();
  const dryRun = useDryRun();
  const command = useFleetCommand();
  const presses = usePresses();

  const [tab, setTab] = useState<Tab>('leaver');
  const [filters, setFilters] = useState<LeaverFilterState>(EMPTY_FILTERS);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [dropping, setDropping] = useState<ItFpRemovalDto | null>(null);
  const [report, setReport] = useState<ItFpSweepReportDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const n = (v: number) => formatNumber(v, locale);

  /**
   * The rows as the check read them, with whatever the QUEUE says about each one laid over the top.
   * This is what makes the progress live: the check is not re-read, the queue is.
   */
  const rows = useMemo((): ItFpLeaverRowDto[] => {
    const base = check.data?.rows ?? NO_ROWS;
    const live = new Map<string, ItFpRemovalDto>();
    for (const r of removals.data?.removals ?? NO_REMOVALS) {
      const key = `${r.machineKey}|${r.userId}`;
      const had = live.get(key);
      // The newest word about this person wins; an open removal always beats a finished one.
      if (had === undefined || new Date(r.createdAt) > new Date(had.createdAt)) live.set(key, r);
    }
    return base.map((row) => {
      const found = live.get(row.rowKey);
      return found === undefined ? row : { ...row, removal: found };
    });
  }, [check.data?.rows, removals.data?.removals]);

  const shown = useMemo(() => rows.filter((r) => matchesFilters(r, filters, locale)), [rows, filters, locale]);
  /** The branches behind the machines this check read — what the per-branch switch may name. */
  const branchChoices = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of check.data?.machines ?? []) {
      if (m.branch.id === null) continue;
      seen.set(m.branch.id, m.branch.name === null ? m.machineName : m.branch.name[locale] || m.branch.name.en || m.branch.name.ar);
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [check.data?.machines, locale]);

  const inTab = (group: ItFpLeaverGroup) => shown.filter((r) => r.group === group);
  const pending = (removals.data?.removals ?? NO_REMOVALS).filter((r) =>
    ['scheduled', 'pendingApproval', 'skipped', 'waiting', 'backingUp', 'commanded'].includes(r.status),
  );
  const history = (removals.data?.removals ?? NO_REMOVALS).filter((r) => ['done', 'failed', 'cancelled'].includes(r.status));

  // Only the rows on screen may stay ticked: a filter that hides a row un-ticks it, so the
  // confirmation's count is always the list the person can actually see.
  const pickable = new Set(shown.map((r) => r.rowKey));
  const chosen = shown.filter((r) => picked.has(r.rowKey));
  const pick = (rowKey: string, on: boolean) => {
    setPicked((s) => {
      const next = new Set([...s].filter((k) => pickable.has(k)));
      if (on) next.add(rowKey);
      else next.delete(rowKey);
      return next;
    });
  };
  /** What «select all leavers» reaches: section (a) only, and only the rows nothing is blocking. */
  const allLeavers = shown.filter((r) => r.group === 'leaver' && r.blockers.length === 0 && r.removal === null);
  const selectAll = (on: boolean) => setPicked(on ? new Set(allLeavers.map((r) => r.rowKey)) : new Set());

  const act = async (id: string, what: () => Promise<unknown>, okKey: string): Promise<void> => {
    setBusyId(id);
    try {
      await what();
      toast.success(t(okKey));
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), errorText(e));
    } finally {
      setBusyId(null);
    }
  };

  const send = async (queueOffline: boolean): Promise<void> => {
    try {
      const outcomes = await remove.mutateAsync({
        items: chosen.map((r) => ({ machineKey: r.machineKey, userId: r.personId })),
        confirmCount: chosen.length,
        queueOffline,
        confirmUnknown: chosen.some((r) => r.group === 'unknown'),
      });
      const queued = outcomes.filter((o) => o.outcome === 'queued').length;
      const refused = outcomes.filter((o) => o.outcome === 'refused');
      setConfirmOpen(false);
      setPicked(new Set());
      if (queued > 0) toast.success(t('it.fp.lv.toast.queued', { n: n(queued) }), t('it.fp.lv.toast.queuedHint'));
      for (const r of refused.slice(0, 5)) toast.warning(t('it.fp.lv.toast.refused', { id: r.userId }), r.reason ?? '');
      if (refused.length > 5) toast.warning(t('it.fp.lv.toast.refusedMore', { n: n(refused.length - 5) }));
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), errorText(e));
    }
  };

  const syncNow = async (machineKey: string): Promise<void> => {
    try {
      await presses.press(`sync:${machineKey}`, () => command.mutateAsync({ kind: 'sync', machineKey }));
      toast.success(t('it.fp.toast.queued'), t('it.fp.lv.toast.syncHint'));
    } catch (e) {
      toastFailure(e, t, locale);
    }
  };

  /** The rehearsal. It writes nothing, so there is nothing to refresh — only a report to show. */
  const runDry = async (): Promise<void> => {
    try {
      setReport(await dryRun.mutateAsync());
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), errorText(e));
    }
  };

  const exportBook = (): void => {
    const data = check.data;
    if (data === undefined) return;
    saveBlob(
      leaversBook(data, shown, tab === 'history' ? history : pending, t, locale),
      xlsxFilename('leavers-on-fingerprint-machines', data.checkedAt.slice(0, 10)),
    );
  };

  if (check.isError) {
    return (
      <PageContainer>
        <ErrorState error={check.error} onRetry={() => void check.refetch()} />
      </PageContainer>
    );
  }

  const data = check.data;
  const tabs: { id: Tab; label: string; count?: string }[] = [
    { id: 'leaver', label: t('it.fp.lv.tab.leaver'), count: n(inTab('leaver').length) },
    { id: 'recentExit', label: t('it.fp.lv.tab.recentExit'), count: n(inTab('recentExit').length) },
    { id: 'unknown', label: t('it.fp.lv.tab.unknown'), count: n(inTab('unknown').length) },
    { id: 'pending', label: t('it.fp.lv.tab.pending'), count: n(pending.length) },
    { id: 'history', label: t('it.fp.lv.tab.history'), count: n(history.length) },
  ];
  const stale = (data?.machines ?? []).filter((m) => m.stale);

  return (
    <PageContainer>
      <FpStyles />
      <SignalStyles />
      <div className="fps">
        <div className="fps-console shadow-card">
          <header className="fps-rail">
            <div className="min-w-0 flex-1">
              <p className="fps-crumb">
                <Link to="/it">{t('it.module.title')}</Link> <span aria-hidden>/</span>{' '}
                <Link to="/it/fingerprint-machines">{t('it.fp.title')}</Link> <span aria-hidden>/</span> {t('it.fp.lv.title')}
              </p>
              <h1 className="fps-title mt-1">{t('it.fp.lv.title')}</h1>
              <p className="fps-dim mt-1 text-[13px]">{t('it.fp.lv.lead')}</p>
              {data !== undefined && (
                <p className="fps-faint mt-1 text-[12px]" role="status">
                  {t('it.fp.lv.checkedAt', { at: formatDateTime(data.checkedAt, locale) })}
                  {data.truncated ? ` · ${t('it.fp.lv.truncated')}` : ''}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <FpsButton solid icon={<SyncIcon className="h-4 w-4" />} onClick={() => void check.refetch()} disabled={check.isFetching}>
                {check.isFetching ? t('it.fp.lv.checking') : t('it.fp.lv.checkNow')}
              </FpsButton>
              <FpsButton icon={<HistoryIcon className="h-4 w-4" />} onClick={exportBook} disabled={data === undefined || shown.length === 0}>
                {t('it.fp.lv.export')}
              </FpsButton>
            </div>
          </header>

          {data !== undefined && (
            <PolicyStrip
              check={data}
              t={t}
              locale={locale}
              onOpen={canManage ? () => setPolicyOpen(true) : null}
              onDryRun={canManage ? () => void runDry() : null}
              dryRunning={dryRun.isPending}
            />
          )}
          {report !== null && <DryRunReport report={report} t={t} locale={locale} />}

          {stale.length > 0 && (
            <div className="fps-wa flex flex-wrap items-center gap-2 px-4 py-3 text-[13px]">
              <AlertIcon className="h-4 w-4 flex-none" />
              {t('it.fp.lv.staleWarn', { n: n(stale.length) })}
            </div>
          )}

          {data === undefined ? (
            <div className="px-4 py-10">
              <div className="fps-skel h-24 w-full" />
            </div>
          ) : (
            <>
              <LeaverCards check={data} t={t} locale={locale} />
              <MachineStrip
                check={data}
                t={t}
                locale={locale}
                onSync={can(IT_FP_VIEW) ? (key) => void syncNow(key) : null}
                syncing={(key) => presses.pressing(`sync:${key}`)}
              />
              <LeaverFilters check={data} value={filters} onChange={setFilters} t={t} locale={locale} />
              <div className="px-4 pt-3">
                <FpTabs value={tab} onChange={setTab} items={tabs} label={t('it.fp.lv.sections')} idBase="fp-lv" />
              </div>
              <div role="tabpanel" id={panelId('fp-lv', tab)} aria-labelledby={tabId('fp-lv', tab)}>
                {tab === 'pending' || tab === 'history' ? (
                  <RemovalTable
                    removals={tab === 'pending' ? pending : history}
                    mode={tab}
                    canManage={canManage}
                    t={t}
                    locale={locale}
                    busyId={busyId}
                    onSkip={(id, on) => void act(id, () => skip.mutateAsync({ id, on }), on ? 'it.fp.lv.toast.skipped' : 'it.fp.lv.toast.unskipped')}
                    onApprove={(id) => void act(id, () => approve.mutateAsync(id), 'it.fp.lv.toast.approved')}
                    onRestore={(id) => void act(id, () => restore.mutateAsync(id), 'it.fp.lv.toast.restoring')}
                    onRetry={(id) => void act(id, () => retry.mutateAsync(id), 'it.fp.lv.toast.retried')}
                    onDropBackup={setDropping}
                  />
                ) : (
                  <>
                    {canManage && (
                      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                        {tab === 'leaver' ? (
                          <label className="flex items-center gap-2 text-[13px]">
                            <input
                              type="checkbox"
                              id="lv-select-all"
                              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600"
                              // Against the LEAVERS only: a ticked unknown in another section is in
                              // the same basket, and comparing the whole basket would show this box
                              // unchecked while every leaver on screen is ticked.
                              checked={allLeavers.length > 0 && allLeavers.every((r) => picked.has(r.rowKey))}
                              onChange={(e) => selectAll(e.target.checked)}
                            />
                            {t('it.fp.lv.selectAll')}
                          </label>
                        ) : (
                          <span className="fps-faint text-[12px]">
                            {tab === 'unknown' ? t('it.fp.lv.unknownOneByOne') : t('it.fp.lv.recentOneByOne')}
                          </span>
                        )}
                        <Button variant="danger" size="sm" className="ms-auto" disabled={chosen.length === 0} onClick={() => setConfirmOpen(true)}>
                          {t('it.fp.lv.removeSelected', { n: n(chosen.length) })}
                        </Button>
                      </div>
                    )}
                    <LeaverTable
                      rows={inTab(tab)}
                      group={tab}
                      picked={picked}
                      onPick={pick}
                      canManage={canManage}
                      t={t}
                      locale={locale}
                      onRetry={(id) => void act(id, () => retry.mutateAsync(id), 'it.fp.lv.toast.retried')}
                      retrying={(id) => busyId === id}
                    />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmRemove
        rows={chosen}
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={(queueOffline) => void send(queueOffline)}
        busy={remove.isPending}
        t={t}
        locale={locale}
      />
      <ConfirmDropBackup
        removal={dropping}
        onClose={() => setDropping(null)}
        onConfirm={() => {
          const r = dropping;
          if (r === null) return;
          void act(r.id, () => dropBackup.mutateAsync(r.id), 'it.fp.lv.toast.backupDropped').then(() => setDropping(null));
        }}
        busy={dropBackup.isPending}
        t={t}
        locale={locale}
      />
      {data !== undefined && (
        <PolicyDialog
          policy={data.policy}
          branches={branchChoices}
          open={policyOpen}
          onClose={() => setPolicyOpen(false)}
          onSave={(next) => {
            void (async () => {
              try {
                await setPolicy.mutateAsync(next);
                setPolicyOpen(false);
                toast.success(t('it.fp.lv.toast.policySaved'));
              } catch (e) {
                toast.error(t('it.fp.toast.failed'), errorText(e));
              }
            })();
          }}
          busy={setPolicy.isPending}
          t={t}
          locale={locale}
        />
      )}
    </PageContainer>
  );
};
