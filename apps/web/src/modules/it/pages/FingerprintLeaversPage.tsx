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
import { useNavigate } from 'react-router-dom';
import {
  IT_FP_LEAVER_QUIET_DAYS,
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
import { DownloadIcon } from '../../../shared/ui/icons';
import { FpStyles, FpTabs, SyncIcon, panelId, tabId } from '../components/fp-ui';
import { FpsButton, SignalStyles } from '../components/fp-signal';
import {
  ConfirmDropBackup,
  ConfirmRemove,
  DryRunReport,
  EMPTY_FILTERS,
  LeaverFilters,
  LeaverTable,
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
import { errorText, toastFailure, useThumbnails } from './FingerprintMachinesPage';
import { ArrowBack, DockAction, FLOOR_CSS, MainAction, StatStrip } from '../components/fp-floor';
import { PropImg, usePropArt } from '../components/fp-props';

type Tab = ItFpLeaverGroup;
type RTab = 'pending' | 'history';
/** The rail that joins the three steps: a node per step, a line running down from it to the next. */
const LV_CSS = `
.lv-flow{list-style:none;margin:0;padding:0}
.lv-stage{position:relative;display:grid;grid-template-columns:52px minmax(0,1fr);column-gap:18px;padding-bottom:30px}
.lv-stage:last-child{padding-bottom:0}
.lv-stage::before{content:'';position:absolute;inset-inline-start:25px;top:56px;bottom:4px;width:3px;border-radius:3px;
  background:linear-gradient(180deg,var(--lv-c,#6366f1),color-mix(in srgb,var(--lv-c,#6366f1) 25%,transparent))}
.lv-stage:last-child::before{display:none}
.lv-stage{--lv-c:#6366f1}
.lv-stage[data-s=done]{--lv-c:#10b981}
.lv-stage[data-s=warn]{--lv-c:#f59e0b}
.lv-stage[data-s=bad]{--lv-c:#ef4444}
.lv-stage[data-s=busy]{--lv-c:#94a3b8}
.lv-node{grid-row:1;width:52px;height:52px;border-radius:999px;display:grid;place-items:center;font-size:20px;font-weight:800;color:#fff;
  background:radial-gradient(circle at 32% 28%,color-mix(in srgb,var(--lv-c) 55%,#fff),var(--lv-c) 70%);
  box-shadow:0 0 0 6px color-mix(in srgb,var(--lv-c) 16%,transparent),0 10px 22px -8px var(--lv-c)}
.lv-head{grid-column:2;display:flex;align-items:center;gap:14px;min-height:52px;margin-bottom:12px;flex-wrap:wrap}
.lv-title{font-size:19px;font-weight:800;line-height:1.2;color:#0f172a}
.lv-text{font-size:13.5px;color:#64748b;margin-top:2px}
.lv-chip{font-size:12.5px;font-weight:600;padding:6px 12px;border-radius:999px;color:#334155;background:#fff;border:1px solid #e2e8f0}
.lv-chip[data-t=active]{color:#4338ca;background:#eef2ff;border-color:#c7d2fe}
.lv-body{grid-column:2;min-width:0}
.lv-warn{display:flex;align-items:center;gap:10px;margin:14px 16px 0;padding:10px 14px;border-radius:14px;font-size:13.5px;
  color:#9a3412;background:#fff7ed;border:1px solid #fed7aa}
.dark .lv-title{color:#f1f5f9}
.dark .lv-text{color:#94a3b8}
.dark .lv-chip{color:#cbd5e1;background:rgba(15,23,42,.6);border-color:#334155}
.dark .lv-chip[data-t=active]{color:#c7d2fe;background:rgba(67,56,202,.25);border-color:#4338ca}
.dark .lv-warn{color:#fdba74;background:rgba(154,52,18,.18);border-color:rgba(251,146,60,.35)}
@media (max-width:640px){.lv-stage{grid-template-columns:36px minmax(0,1fr);column-gap:10px}.lv-node{width:36px;height:36px;font-size:15px}.lv-stage::before{inset-inline-start:17px;top:40px}}
`;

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
  const navigate = useNavigate();
  const thumbs = useThumbnails();
  const { art } = usePropArt();

  const [tab, setTab] = useState<Tab>('leaver');
  const [rtab, setRtab] = useState<RTab>('pending');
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
      leaversBook(data, shown, rtab === 'history' ? history : pending, t, locale),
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
  ];
  const rtabs: { id: RTab; label: string; count?: string }[] = [
    { id: 'pending', label: t('it.fp.lv.tab.pending'), count: n(pending.length) },
    { id: 'history', label: t('it.fp.lv.tab.history'), count: n(history.length) },
  ];
  const stale = (data?.machines ?? []).filter((m) => m.stale);

  const totals = data?.totals;
  const thumbsOk = thumbs !== null;
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/it/fingerprint-machines');
  };

  return (
    <PageContainer>
      <FpStyles />
      <SignalStyles />
      <style>{FLOOR_CSS}</style>
      <style>{LV_CSS}</style>
      <div className="fps fpo">
        {/* ── The way back, what this page is, and its two actions ── */}
        <header className="fpo-bar">
          <button type="button" className="fpo-back" onClick={goBack}>
            <ArrowBack />
            {t('it.fp.x.backNetwork')}
          </button>
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="fpo-h1">{t('it.fp.lv.title')}</h1>
            <p className="fpo-live mt-1" role="status">
              <span className="fpo-dot" data-s={totals === undefined ? 'ok' : totals.leavers > 0 ? 'bad' : totals.unknownScanning > 0 ? 'warn' : 'ok'} aria-hidden />
              {data === undefined
                ? t('it.fp.lv.checking')
                : `${t('it.fp.lv.checkedAt', { at: formatDateTime(data.checkedAt, locale) })}${data.truncated ? ` · ${t('it.fp.lv.truncated')}` : ''}`}
            </p>
          </div>
          <div className="fpo-actions">
            <nav className="fpo-dock" aria-label={t('it.fp.o.actions')}>
              <DockAction icon={<DownloadIcon />} label={t('it.fp.lv.export')} onClick={exportBook} disabled={data === undefined || shown.length === 0} />
            </nav>
            <MainAction
              icon={<SyncIcon />}
              label={check.isFetching ? t('it.fp.lv.checking') : t('it.fp.lv.checkNow')}
              onClick={() => void check.refetch()}
              disabled={check.isFetching}
            />
          </div>
        </header>

        {/* ── One flow, top to bottom: 1 Check → 2 Review → 3 Remove safely, joined by a rail ── */}
        <ol className="lv-flow">
          {/* ── 1. Check: what was read, from which machines, and how fresh ── */}
          <li className="lv-stage" data-s={data === undefined ? 'busy' : stale.length > 0 ? 'warn' : 'done'}>
            <span className="lv-node fpo-num" aria-hidden>{n(1)}</span>
            <div className="lv-head">
              <PropImg art={art} name="records" size={46} />
              <div className="min-w-0 flex-1">
                <h2 className="lv-title">{t('it.fp.lv.step1')}</h2>
                <p className="lv-text">{t('it.fp.lv.step1Text')}</p>
              </div>
              {totals !== undefined && (
                <span className="lv-chip fpo-num">
                  {n(totals.machines)} {t('it.fp.lv.card.machines')} · {t('it.fp.lv.card.machinesHint', { n: n(totals.branches) })}
                </span>
              )}
            </div>
            <div className="lv-body">
              {data === undefined ? (
                <span className="fps-skel block h-24 rounded-[22px]" aria-hidden />
              ) : (
                <section className="fpo-panel" aria-label={t('it.fp.lv.machines')}>
                  {stale.length > 0 && (
                    <div className="lv-warn" role="status">
                      <PropImg art={art} name="beacon" size={30} />
                      {t('it.fp.lv.staleWarn', { n: n(stale.length) })}
                    </div>
                  )}
                  <ul className="fpo-mrow">
                    {data.machines.map((m) => (
                      <li key={m.machineKey} className="fpo-mcard" data-stale={m.stale}>
                        {thumbsOk ? <img src={m.serverOnline ? thumbs.online : thumbs.offline} alt="" /> : <span className="fpo-well h-[46px] w-[46px]" />}
                        <span className="min-w-0 flex-1">
                          <b title={m.machineName}>{m.machineName}</b>
                          <span className="s fpo-num">{t('it.fp.lv.ofPeople', { n: n(m.leavers + m.recentExits), total: n(m.people) })}</span>
                          {m.stale ? (
                            <span className="w">{t('it.fp.lv.stale', { at: formatDateTime(m.peopleAt, locale) })}</span>
                          ) : (
                            <span className="s">{t('it.fp.lv.readAt', { at: formatDateTime(m.peopleAt, locale) })}</span>
                          )}
                        </span>
                        {can(IT_FP_VIEW) && m.serverOnline && (
                          <FpsButton small icon={<SyncIcon className="h-4 w-4" />} label={t('it.fp.sync')} loading={presses.pressing(`sync:${m.machineKey}`)} onClick={() => void syncNow(m.machineKey)} />
                        )}
                      </li>
                    ))}
                  </ul>
                  {data.skipped.length > 0 && (
                    <p className="fpo-sub px-5 pb-4">
                      {t('it.fp.lv.skipped')} {data.skipped.map((x) => `${x.machineName} (${t(`it.fp.lv.skip.${x.reason}`)})`).join(' · ')}
                    </p>
                  )}
                </section>
              )}
            </div>
          </li>

          {/* ── 2. Review: the counts ARE the sections; filters and the people sit right under them ── */}
          <li className="lv-stage" data-s={totals === undefined ? 'busy' : totals.leavers > 0 ? 'bad' : 'done'}>
            <span className="lv-node fpo-num" aria-hidden>{n(2)}</span>
            <div className="lv-head">
              <PropImg art={art} name="people" size={46} />
              <div className="min-w-0 flex-1">
                <h2 className="lv-title">{t('it.fp.lv.step2')}</h2>
                <p className="lv-text">{t('it.fp.lv.step2Text')}</p>
              </div>
            </div>
            <div className="lv-body space-y-3">
              {totals === undefined ? (
                <span className="fps-skel block h-24 rounded-[22px]" aria-hidden />
              ) : (
                <StatStrip
                  art={art}
                  locale={locale}
                  items={[
                    {
                      id: 'leavers',
                      prop: totals.leavers > 0 ? 'beacon' : 'beaconCalm',
                      label: t('it.fp.lv.card.leavers'),
                      value: totals.leavers,
                      tone: totals.leavers > 0 ? 'bad' : 'ok',
                      hint: t('it.fp.lv.card.leaversHint', { n: n(totals.ready) }),
                      pressed: tab === 'leaver',
                      onPress: () => setTab('leaver'),
                    },
                    {
                      id: 'recent',
                      prop: 'calendar',
                      label: t('it.fp.lv.card.recent'),
                      value: totals.recentExits,
                      tone: totals.recentExits > 0 ? 'warn' : 'plain',
                      hint: t('it.fp.lv.card.recentHint'),
                      pressed: tab === 'recentExit',
                      onPress: () => setTab('recentExit'),
                    },
                    {
                      id: 'unknown',
                      prop: 'fingerprint',
                      label: t('it.fp.lv.card.unknown'),
                      value: totals.unknown,
                      tone: 'plain',
                      hint: t('it.fp.lv.card.unknownHint'),
                      pressed: tab === 'unknown',
                      onPress: () => setTab('unknown'),
                    },
                    {
                      id: 'scanning',
                      prop: 'records',
                      label: t('it.fp.lv.card.scanning'),
                      value: totals.unknownScanning,
                      tone: totals.unknownScanning > 0 ? 'warn' : 'plain',
                      hint: t('it.fp.lv.card.scanningHint', { days: n(IT_FP_LEAVER_QUIET_DAYS) }),
                    },
                  ]}
                />
              )}
              {data !== undefined && (
                <section className="fpo-panel fps-console overflow-hidden">
                  <LeaverFilters check={data} value={filters} onChange={setFilters} t={t} locale={locale} />
                  <div className="px-4 pt-3">
                    <FpTabs value={tab} onChange={setTab} items={tabs} label={t('it.fp.lv.sections')} idBase="fp-lv" />
                  </div>
                  <div role="tabpanel" id={panelId('fp-lv', tab)} aria-labelledby={tabId('fp-lv', tab)}>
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
                          <span className="fpo-sub">{tab === 'unknown' ? t('it.fp.lv.unknownOneByOne') : t('it.fp.lv.recentOneByOne')}</span>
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
                  </div>
                </section>
              )}
            </div>
          </li>

          {/* ── 3. Remove safely: the automatic mode, what is waiting, and what was done ── */}
          <li className="lv-stage" data-s={pending.length > 0 ? 'active' : 'done'}>
            <span className="lv-node fpo-num" aria-hidden>{n(3)}</span>
            <div className="lv-head">
              <PropImg art={art} name="hardDisk" size={46} />
              <div className="min-w-0 flex-1">
                <h2 className="lv-title">{t('it.fp.lv.step3')}</h2>
                <p className="lv-text">{t('it.fp.lv.step3Text')}</p>
              </div>
              {pending.length > 0 && (
                <span className="lv-chip fpo-num" data-t="active">
                  {n(pending.length)} {t('it.fp.lv.tab.pending')}
                </span>
              )}
            </div>
            <div className="lv-body">
              {data !== undefined && (
                <section className="fpo-panel fps-console overflow-hidden">
                  <PolicyStrip
                    check={data}
                    t={t}
                    locale={locale}
                    onOpen={canManage ? () => setPolicyOpen(true) : null}
                    onDryRun={canManage ? () => void runDry() : null}
                    dryRunning={dryRun.isPending}
                  />
                  {report !== null && <DryRunReport report={report} t={t} locale={locale} />}
                  <div className="border-t border-[color:var(--edge)] px-4 pt-3">
                    <FpTabs value={rtab} onChange={setRtab} items={rtabs} label={t('it.fp.lv.step3')} idBase="fp-lv-r" />
                  </div>
                  <div role="tabpanel" id={panelId('fp-lv-r', rtab)} aria-labelledby={tabId('fp-lv-r', rtab)}>
                    <RemovalTable
                      removals={rtab === 'pending' ? pending : history}
                      mode={rtab}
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
                  </div>
                </section>
              )}
            </div>
          </li>
        </ol>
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
