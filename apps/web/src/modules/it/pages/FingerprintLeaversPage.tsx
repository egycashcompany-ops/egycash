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
// one way this screen could delete the wrong person. The QUEUE is followed every few seconds
// instead, and overlaid on the rows by key, so «saving the fingerprints → sent → done» moves on
// each row while the rows themselves stay where they were put.
//
// THE WORK IS THE SERVER'S. A few people at a time on each machine, the rest waiting in ECMS, and
// every number of the progress worked out there: the page can be closed, refreshed or opened by
// somebody else in the middle of five hundred people and it shows the same.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  IT_FP_LEAVER_QUIET_DAYS,
  IT_FP_MANAGE,
  IT_FP_VIEW,
  itFpRemovalReason,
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
import { SearchInput } from '../../../shared/ui/SearchInput';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { saveBlob } from '../../../shared/lib/api-client';
import { formatDateTime, formatNumber } from '../../../shared/lib/format';
import { xlsxFilename } from '../../../shared/lib/xlsx-writer';
import { DownloadIcon } from '../../../shared/ui/icons';
import { FpStyles, FpTabs, SyncIcon, panelId, tabId } from '../components/fp-ui';
import { SignalStyles } from '../components/fp-signal';
import {
  BranchPicker,
  ConfirmDropBackup,
  ConfirmRemove,
  ConfirmRemoveAdmin,
  DryRunReport,
  EMPTY_FILTERS,
  LeaverFilters,
  leaverScope,
  LeaverTable,
  PolicyDialog,
  PolicyStrip,
  RemovalTable,
  branchText,
  matchesFilters,
  twoLines,
  type LeaverFilterState,
} from '../components/fp-leavers';
import { QueueBoard, RetryDialog, StopDialog, queueCards, type RetryAsk } from '../components/fp-leaver-queue';
import { failedOf, isAbout, removalsById, rowsNow, selectable } from '../lib/fp-leaver-state';
import { leaversBook } from '../lib/fp-leavers-xlsx';
import { adminStep, withoutAdmin, type AdminStep } from '../lib/fp-leaver-admin';
import {
  useApproveRemoval,
  useDeleteRemovalBackup,
  useDryRun,
  useFoundRemovals,
  useOpenRemovals,
  usePastRemovals,
  useLeaversCheck,
  useRemovalsLive,
  useRemoveLeavers,
  useRestoreRemoval,
  useRetryFailed,
  useRetryPreview,
  useRetryRemoval,
  useSetPolicy,
  useSkipRemoval,
  useStopRemovals,
} from '../api/fingerprint-leavers-api';
import { useAdminChanges, useFleetCommand, useMachineNow, usePresses } from '../api/fingerprint-fleet-api';
import { errorText, offlineLine, toastFailure } from './FingerprintMachinesPage';
import { ArrowBack, DockAction, FLOOR_CSS, MainAction, StatStrip } from '../components/fp-floor';
import { machinesText } from '../components/fp-board';
import { PropImg, TERMINAL_ART, usePropArt } from '../components/fp-props';
import { SkelBranches, SkelRows, SkelStrip } from '../components/fp-skeleton';
import { RoomStyles } from '../components/fp-room';

type Tab = ItFpLeaverGroup;
type RTab = 'pending' | 'history';
/** The rail that joins the three steps: a node per step, a line running down from it to the next. */
const LV_CSS = `
.lv-flow{list-style:none;margin:0;padding:0}
.lv-stage{position:relative;display:grid;grid-template-columns:52px minmax(0,1fr);column-gap:18px;padding-bottom:30px}
.lv-stage:last-child{padding-bottom:0}
.lv-stage::before{content:'';position:absolute;inset-inline-start:25px;top:56px;bottom:4px;width:2px;border-radius:2px;background:var(--fp-line2)}
.lv-stage:last-child::before{display:none}
/* The node is neutral until its step has something to say: amber for old data, red for leavers found, accent for a step in hand. */
.lv-node{grid-row:1;width:52px;height:52px;border-radius:999px;display:grid;place-items:center;font-size:20px;font-weight:800;
  color:var(--fp-ink);background:var(--fp-s1);border:2px solid var(--fp-line2)}
.lv-stage[data-s=warn]>.lv-node{color:var(--fp-warn);border-color:var(--fp-warn-mark)}
.lv-stage[data-s=bad]>.lv-node{color:var(--fp-bad);border-color:var(--fp-bad-mark)}
.lv-stage[data-s=active]>.lv-node{color:var(--fp-br-ink);border-color:var(--fp-br)}
.lv-head{grid-column:2;display:flex;align-items:center;gap:14px;min-height:52px;margin-bottom:12px;flex-wrap:wrap}
.lv-title{font-size:19px;font-weight:800;line-height:1.2;color:var(--fp-ink)}
.lv-text{font-size:13.5px;color:var(--fp-mute);margin-top:2px}
.lv-chip{font-size:12.5px;font-weight:600;padding:6px 12px;border-radius:999px;color:var(--fp-mute);background:var(--fp-s1);border:1px solid var(--fp-line2)}
.lv-scope{display:inline-flex;align-items:center;gap:10px;max-width:100%;padding-inline-end:6px}
.lv-scope b{font-weight:700}
.lv-scope button{flex:none;height:26px;padding:0 11px;border-radius:99px;font-weight:700;color:#fff;background:var(--fp-br-solid);transition:filter .15s}
.lv-scope button:hover{filter:brightness(1.1)}.lv-scope button:focus-visible{outline:2px solid var(--fp-br);outline-offset:2px}
.lv-chip[data-t=active]{color:var(--fp-br-ink);background:var(--fp-br-soft);border-color:var(--fp-br-line)}
.lv-body{grid-column:2;min-width:0}
.lv-warn{display:flex;align-items:center;gap:10px;margin:16px 16px 0;padding:10px 14px;border-radius:14px;font-size:13.5px;
  color:var(--fp-ink);background:var(--fp-s2);border:1px solid var(--fp-line)}
/* Branches, then the machines of the one that is open. */
.lv-pick{padding:16px}
.lv-branches{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px}
.lv-branch{display:flex;align-items:center;gap:12px;min-width:0;padding-block:10px;padding-inline:10px 14px;border-radius:16px;text-align:start;cursor:pointer;
  color:var(--fp-ink);background:var(--fp-s2);border:1px solid var(--fp-line);transition:border-color .15s,background-color .15s}
.lv-branch:hover{border-color:var(--fp-br-line)}
.lv-branch[aria-expanded=true]{background:var(--fp-br-soft);border-color:var(--fp-br)}
.lv-branch b,.lv-machines b{display:block;font-size:14px;font-weight:700}
.lv-branch:focus-visible,.lv-machines li>button:first-child:focus-visible{outline:2px solid var(--fp-br);outline-offset:2px}
.lv-old{flex:none;width:8px;height:8px;border-radius:99px;background:var(--fp-warn-fill)}
.lv-chev{flex:none;width:16px;height:16px;color:var(--fp-mute);transition:transform .2s}
.lv-branch[aria-expanded=true] .lv-chev{transform:rotate(180deg)}
.lv-machines{list-style:none;margin:12px 0 0;padding:0;border:1px solid var(--fp-line);border-radius:16px;overflow:hidden}
.lv-machines li{display:flex;align-items:center;gap:12px;padding-inline-end:14px}
.lv-machines li+li{border-top:1px solid var(--fp-line)}
.lv-machines li:hover{background:var(--fp-tint2)}
.lv-machines li[data-on=true]{background:var(--fp-br-soft)}
.lv-machines li>button:first-child{display:flex;flex:1;align-items:center;gap:12px;min-width:0;min-height:60px;padding-block:8px;padding-inline:14px 0;text-align:start;cursor:pointer;color:var(--fp-ink);border-radius:15px}
.lv-dot{display:grid;place-items:center;flex:none;width:18px;height:18px;border-radius:99px;border:2px solid var(--fp-line2);color:#fff}
.lv-machines li[data-on=true] .lv-dot{border-color:var(--fp-br);background:var(--fp-cta)}
.lv-nums{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 18px;font-size:12.5px;color:var(--fp-mute);font-variant-numeric:tabular-nums}
.lv-nums b{display:inline;font-size:inherit;color:var(--fp-ink)}
.lv-2.lv-warnt{color:var(--fp-warn)}
@media (prefers-reduced-motion:reduce){.lv-chev,.lv-branch{transition:none}}
/* The two tables. Two lines a row at most, and every fact said once. */
.lv-tabs [role=tablist]{border-bottom:0}
.lv-tbl thead th{padding:0 14px;white-space:nowrap}
.lv-tbl tbody td{height:60px;padding:9px 14px;color:var(--fp-ink);line-height:1.35}
.lv-tbl tr>:first-child{padding-inline-start:20px}.lv-tbl tr>:last-child{padding-inline-end:20px}
.lv-tbl tbody tr:last-child td{border-bottom:0}
.lv-tbl td.end button{white-space:nowrap}
.lv-tbl tbody tr[data-picked=true] td{background:var(--fp-br-soft)}
.lv-tbl .lv-tick{width:44px;padding-inline-end:0;color:var(--fp-dim)}
.lv-tbl .lv-tick input{display:block}
/* Our own tick box: the browser's is a grey block on the dark page. */
.fpo input[type=checkbox]{appearance:none;flex:none;width:18px;height:18px;margin:0;border-radius:5px;border:2px solid var(--fp-dim);background:var(--fp-s1) center/12px no-repeat;cursor:pointer}
.fpo input[type=checkbox]:checked{border-color:var(--fp-br);background-color:#4f46e5;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='white' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2 6.3 4.8 9 10 3.4'/%3E%3C/svg%3E")}
.fpo input[type=checkbox]:focus-visible{outline:2px solid var(--fp-br);outline-offset:2px}
.lv-who{font-weight:650;color:var(--fp-ink)}
.lv-1{display:block;font-variant-numeric:tabular-nums;white-space:nowrap}
.lv-2{display:block;margin-top:2px;font-size:12px;color:var(--fp-mute)}
.lv-2.lv-bad{color:var(--fp-bad)}
.lv-none{color:var(--fp-dim)}
.lv-id{font-variant-numeric:tabular-nums;font-weight:600}
.lv-st{display:inline-flex;align-items:flex-start;gap:9px;min-width:0}
.lv-st>i{flex:none;width:8px;height:8px;margin-top:6px;border-radius:99px;background:var(--fp-line2)}
.lv-st[data-t=ok]>i{background:var(--fp-ok-fill)}.lv-st[data-t=warn]>i{background:var(--fp-warn-fill)}
.lv-st[data-t=bad]>i{background:var(--fp-bad-fill)}.lv-st[data-t=br]>i{background:var(--fp-br)}
.lv-st b{display:block;font-weight:600;color:var(--fp-ink)}
.lv-pager{padding:2px 20px;border-top:1px solid var(--fp-line)}
.lv-pager button:not([aria-current]),.lv-pager select{background:var(--fp-s1)}
/* How far each machine is: its name and actions, the bar, then the numbers. */
.lv-runs{list-style:none;margin:0;padding:0}
.lv-run{display:grid;gap:10px;padding:14px 20px;border-top:1px solid var(--fp-line)}
.lv-run-head,.lv-run-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}
.lv-run-foot{justify-content:space-between}
.lv-run .lv-nums{justify-content:flex-start}
.lv-run .lv-nums [data-bad=true],.lv-run .lv-nums [data-bad=true] b{color:var(--fp-bad)}
.lv-run .fpo-fill{transition:width .4s}
.lv-left{font-size:12.5px;color:var(--fp-ink);font-variant-numeric:tabular-nums}
@media (prefers-reduced-motion:reduce){.lv-run .fpo-fill{transition:none}}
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
  const openRemovals = useOpenRemovals();
  const pastRemovals = usePastRemovals(check.data?.checkedAt);
  const [person, setPerson] = useState('');
  const found = useFoundRemovals(person.trim(), check.data?.checkedAt);
  const live = useRemovalsLive(check.data?.checkedAt);
  const remove = useRemoveLeavers();
  const stop = useStopRemovals();
  const retryFailed = useRetryFailed();
  const retryPreview = useRetryPreview();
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
  const [adminRow, setAdminRow] = useState<ItFpLeaverRowDto | null>(null);
  /** The machines «Stop» was pressed for, by key: what the dialog says moves on with them. */
  const [stopping, setStopping] = useState<readonly string[] | null>(null);
  const [retryAsk, setRetryAsk] = useState<RetryAsk | null>(null);
  const n = (v: number) => formatNumber(v, locale);

  /** How taking the admin role off is going, for the rows it was asked for since this check. */
  const adminChanges = useAdminChanges(check.data?.rows.some((r) => r.admin) ?? false);
  const adminSteps = useMemo((): ReadonlyMap<string, AdminStep> => {
    const steps = new Map<string, AdminStep>();
    for (const row of check.data?.rows ?? NO_ROWS) {
      const step = adminStep(row, adminChanges?.get(row.rowKey), check.data?.checkedAt ?? '');
      if (step !== null) steps.set(row.rowKey, step);
    }
    return steps;
  }, [check.data?.rows, check.data?.checkedAt, adminChanges]);

  /** Every removal the page knows of: the search's, the check's, the two lists', then what changed since. */
  const removals = useMemo(
    () =>
      removalsById(
        found.data?.removals ?? NO_REMOVALS,
        (check.data?.rows ?? NO_ROWS).flatMap((r) => (r.removal === null ? [] : [r.removal])),
        pastRemovals.data?.removals ?? NO_REMOVALS,
        openRemovals.data?.removals ?? NO_REMOVALS,
        Object.values(live.data?.changed ?? {}),
      ),
    [check.data?.rows, found.data?.removals, pastRemovals.data?.removals, openRemovals.data?.removals, live.data?.changed],
  );
  const known = useMemo(() => [...removals.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [removals]);

  /**
   * The rows as the check read them, with whatever the QUEUE says about each one laid over the top.
   * This is what makes the progress live: the check is not re-read, the queue is. The same goes for
   * an admin role taken off from here: the row opens when the machine has answered.
   */
  const rows = useMemo((): ItFpLeaverRowDto[] => {
    const read = (check.data?.rows ?? NO_ROWS).map((r) => (adminSteps.get(r.rowKey)?.at === 'done' ? withoutAdmin(r) : r));
    return rowsNow(read, removals, check.data?.checkedAt ?? '');
  }, [check.data?.rows, check.data?.checkedAt, removals, adminSteps]);

  const shown = useMemo(() => rows.filter((r) => matchesFilters(r, filters, locale)), [rows, filters, locale]);
  /** The numbers of step 2: the whole check, or only the branch or machine chosen in step 1. */
  const scope = useMemo(() => (check.data === undefined ? null : leaverScope(check.data, rows, filters, locale)), [check.data, rows, filters, locale]);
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
  const isOver = (r: ItFpRemovalDto): boolean => ['done', 'failed', 'cancelled'].includes(r.status);
  const pending = known.filter((r) => !isOver(r));
  const history = known.filter(isOver);
  const searched = person.trim() !== '';
  const listed = (over: boolean): ItFpRemovalDto[] => (over ? history : pending).filter((r) => isAbout(r, person));
  /** All there are, past the ones the page holds. */
  const all = openRemovals.data?.totals;
  const historyCount = Math.max(history.length, all === undefined ? 0 : all.done + all.failed + all.cancelled);

  /** The machines at work, and the ones with failed removals left from before. */
  const cards = useMemo(() => {
    const failed = new Map<string, { name: string; branch: string; ids: string[] }>();
    for (const r of rows) {
      const [id] = failedOf([r]);
      if (id === undefined) continue;
      const had = failed.get(r.machineKey) ?? { name: r.machineName, branch: branchText(r, locale), ids: [] };
      failed.set(r.machineKey, { ...had, ids: [...had.ids, id] });
    }
    return queueCards(live.data?.machines ?? [], failed, locale);
  }, [rows, live.data?.machines, locale]);
  const failedShown = failedOf(inTab(tab));
  const toStop = stopping === null ? null : (live.data?.machines ?? []).filter((m) => stopping.includes(m.machineKey));

  // Only the rows on screen may stay ticked: a filter that hides a row un-ticks it, so the
  // confirmation's count is always the list the person can actually see.
  const pickable = new Set(shown.map((r) => r.rowKey));
  const chosen = shown.filter((r) => picked.has(r.rowKey) && selectable(r, check.data?.checkedAt ?? ''));
  const pick = (rowKey: string, on: boolean) => {
    setPicked((s) => {
      const next = new Set([...s].filter((k) => pickable.has(k)));
      if (on) next.add(rowKey);
      else next.delete(rowKey);
      return next;
    });
  };
  /**
   * What «select all leavers» reaches: section (a) only, and only the rows nothing is blocking. A
   * past removal blocks nothing, so somebody put back on the machine is among them.
   */
  const checkedAt = check.data?.checkedAt ?? '';
  // On its way, or gone: its tick goes with it, and never comes back by itself.
  useEffect(() => {
    const free = new Set(rows.filter((r) => selectable(r, checkedAt)).map((r) => r.rowKey));
    setPicked((s) => ([...s].every((k) => free.has(k)) ? s : new Set([...s].filter((k) => free.has(k)))));
  }, [rows, checkedAt]);
  const allLeavers = shown.filter((r) => r.group === 'leaver' && selectable(r, checkedAt));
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
      const queued = outcomes.filter((o) => o.outcome === 'queued' && o.reason === null).length;
      const already = outcomes.filter((o) => o.outcome === 'queued' && o.reason !== null).length;
      const refused = outcomes.filter((o) => o.outcome === 'refused');
      setConfirmOpen(false);
      setPicked(new Set());
      if (queued > 0) toast.success(t('it.fp.lv.toast.queued', { n: n(queued) }), t('it.fp.lv.toast.queuedHint'));
      if (already > 0) toast.warning(t('it.fp.lv.toast.already', { n: n(already) }));
      for (const r of refused.slice(0, 5)) {
        const why = itFpRemovalReason(r.reason);
        const said = r.blocker !== null ? twoLines(t(`it.fp.lv.block.${r.blocker}`)).text : why !== null ? t(`it.fp.lv.why.${why}`) : (r.reason ?? '');
        toast.warning(t('it.fp.lv.toast.refused', { id: r.userId }), said);
      }
      if (refused.length > 5) toast.warning(t('it.fp.lv.toast.refusedMore', { n: n(refused.length - 5) }));
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), errorText(e));
    }
  };

  /** Asked first, so what is confirmed is the number that will really go. */
  const askRetry = async (ids: string[], name: string | null): Promise<void> => {
    const ask: RetryAsk = { name, total: ids.length, answer: null, error: null };
    setRetryAsk(ask);
    try {
      const answer = await retryPreview.mutateAsync(ids);
      // Closed, or opened for another machine, while the server was working it out.
      setRetryAsk((now) => (now === ask ? { ...ask, answer } : now));
    } catch (e) {
      setRetryAsk((now) => (now === ask ? { ...ask, error: errorText(e) } : now));
    }
  };
  const retryAll = async (ids: string[]): Promise<void> => {
    try {
      const { ids: queued } = await retryFailed.mutateAsync({ ids, preview: false });
      setRetryAsk(null);
      if (queued.length === 0) toast.warning(t('it.fp.lv.retryAll.none'));
      else toast.success(t('it.fp.lv.toast.queued', { n: n(queued.length) }), t('it.fp.lv.toast.queuedHint'));
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), errorText(e));
    }
  };
  const stopNow = async (machineKeys: string[]): Promise<void> => {
    try {
      const { stopped, finishing } = await stop.mutateAsync({ machineKeys });
      setStopping(null);
      const rest = finishing > 0 ? t('it.fp.lv.stop.inProgress', { n: n(finishing) }) : undefined;
      if (stopped === 0) toast.warning(t('it.fp.lv.toast.stoppedNone'), rest);
      else toast.success(t('it.fp.lv.toast.stopped', { n: n(stopped) }), rest);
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

  // Read when the dialog opens, not from the check: who else is an admin there now, and whether the
  // machine answers. The server refuses both cases too; this says so before the press.
  const adminMachine = useMachineNow(adminRow?.machineKey ?? null);
  const adminOn = adminMachine.data?.machine ?? null;
  const onlyAdmin = adminOn !== null && adminOn.admins.length <= 1;
  const adminStop = adminOn === null ? null : onlyAdmin ? t('it.fp.lv.admin.only', { machine: adminOn.name }) : offlineLine(adminOn, t, locale);
  const dropAdmin = async (row: ItFpLeaverRowDto): Promise<void> => {
    try {
      await presses.press(`admin:${row.rowKey}`, () => command.mutateAsync({ kind: 'remove_admin', machineKey: row.machineKey, userId: row.personId }));
      setAdminRow(null);
      toast.success(t('it.fp.toast.queued'));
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
      leaversBook(data, shown, listed(rtab === 'history'), t, locale),
      xlsxFilename('leavers-on-fingerprint-machines', data.checkedAt.slice(0, 10)),
    );
  };

  /** A check that fails leaves the one on screen, with the queue and its «Stop» beside it. */
  const checkNow = async (): Promise<void> => {
    const again = await check.refetch();
    if (again.isError && again.data !== undefined) toast.error(t('it.fp.toast.failed'), errorText(again.error));
  };

  if (check.isError && check.data === undefined) {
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
    { id: 'pending', label: t('it.fp.lv.tab.pending'), count: n(listed(false).length) },
    { id: 'history', label: t('it.fp.lv.tab.history'), count: n(searched ? listed(true).length : historyCount) },
  ];
  const stale = (data?.machines ?? []).filter((m) => m.stale);

  const totals = data?.totals;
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
      <RoomStyles />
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
              onClick={() => void checkNow()}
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
                <SkelBranches />
              ) : (
                <section className="fpo-panel" aria-label={t('it.fp.lv.machines')}>
                  {stale.length > 0 && (
                    <div className="lv-warn" role="status">
                      <PropImg art={art} name="beaconWarn" size={30} />
                      {t('it.fp.lv.staleWarn', { n: n(stale.length) })}
                    </div>
                  )}
                  <BranchPicker
                    check={data}
                    value={filters}
                    onChange={setFilters}
                    onSync={can(IT_FP_VIEW) ? (key) => void syncNow(key) : null}
                    syncing={(key) => presses.pressing(`sync:${key}`)}
                    picture={(of, up) =>
                      of === 'branch' ? (
                        <PropImg art={art} name={up ? 'building' : 'buildingDark'} size={48} />
                      ) : (
                        <img src={up ? TERMINAL_ART.online : TERMINAL_ART.offline} alt="" width={44} height={36} className="shrink-0 object-contain" style={{ width: 44, height: 36 }} />
                      )
                    }
                    t={t}
                    locale={locale}
                  />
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
          <li className="lv-stage" data-s={scope === null ? 'busy' : scope.leavers > 0 ? 'bad' : 'done'}>
            <span className="lv-node fpo-num" aria-hidden>{n(2)}</span>
            <div className="lv-head">
              <PropImg art={art} name="people" size={46} />
              <div className="min-w-0 flex-1">
                <h2 className="lv-title">{t('it.fp.lv.step2')}</h2>
                <p className="lv-text">{t('it.fp.lv.step2Text')}</p>
              </div>
              {/* Whose numbers these are, and the way back to everybody's. */}
              {scope !== null && scope.kind !== 'all' && (
                <span className="lv-chip lv-scope" data-t="active">
                  <b className="truncate">{scope.name}</b>
                  <button type="button" onClick={() => setFilters((f) => ({ ...f, branch: '', machine: '' }))}>
                    {t('it.fp.lv.scope.clear')}
                  </button>
                </span>
              )}
            </div>
            <div className="lv-body space-y-3">
              {scope === null ? (
                <>
                  <SkelStrip cells={5} />
                  <SkelRows rows={5} tabs={3} />
                </>
              ) : (
                <StatStrip
                  art={art}
                  locale={locale}
                  items={[
                    {
                      id: 'people',
                      prop: scope.kind === 'branch' ? (scope.online ? 'building' : 'buildingDark') : 'people',
                      src: scope.kind === 'machine' ? TERMINAL_ART[scope.online ? 'online' : 'offline'] : null,
                      label: t('it.fp.lv.card.people'),
                      value: scope.people,
                      tone: 'plain',
                      hint: scope.kind === 'machine' ? (scope.name ?? '') : `${scope.name === null ? '' : `${scope.name} · `}${machinesText(scope.machines, t, locale)}`,
                    },
                    {
                      id: 'leavers',
                      prop: scope.leavers > 0 ? 'beacon' : 'beaconCalm',
                      label: t('it.fp.lv.card.leavers'),
                      value: scope.leavers,
                      tone: scope.leavers > 0 ? 'bad' : 'ok',
                      hint: t('it.fp.lv.card.leaversHint', { n: n(scope.ready) }),
                      pressed: tab === 'leaver',
                      onPress: () => setTab('leaver'),
                    },
                    {
                      id: 'recent',
                      prop: 'calendar',
                      label: t('it.fp.lv.card.recent'),
                      value: scope.recentExits,
                      tone: scope.recentExits > 0 ? 'warn' : 'plain',
                      hint: t('it.fp.lv.card.recentHint'),
                      pressed: tab === 'recentExit',
                      onPress: () => setTab('recentExit'),
                    },
                    {
                      id: 'unknown',
                      prop: 'fingerprint',
                      label: t('it.fp.lv.card.unknown'),
                      value: scope.unknown,
                      tone: 'plain',
                      hint: t('it.fp.lv.card.unknownHint'),
                      pressed: tab === 'unknown',
                      onPress: () => setTab('unknown'),
                    },
                    {
                      id: 'scanning',
                      prop: 'records',
                      label: t('it.fp.lv.card.scanning'),
                      value: scope.unknownScanning,
                      tone: scope.unknownScanning > 0 ? 'warn' : 'plain',
                      hint: t('it.fp.lv.card.scanningHint', { days: n(IT_FP_LEAVER_QUIET_DAYS) }),
                    },
                  ]}
                />
              )}
              {data !== undefined && (
                <section className="fpo-panel fps-console fpx overflow-hidden">
                  <LeaverFilters check={data} value={filters} onChange={setFilters} t={t} locale={locale} />
                  <div className="lv-tabs px-4 pt-2">
                    <FpTabs value={tab} onChange={setTab} items={tabs} label={t('it.fp.lv.sections')} idBase="fp-lv" />
                  </div>
                  <div role="tabpanel" id={panelId('fp-lv', tab)} aria-labelledby={tabId('fp-lv', tab)}>
                    {canManage && (
                      <div className="flex min-h-[56px] flex-wrap items-center gap-3 px-5 py-2.5">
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
                        {failedShown.length > 0 && (
                          <Button variant="secondary" size="sm" className="ms-auto" onClick={() => void askRetry(failedShown, null)}>
                            {t('it.fp.lv.retryAll', { n: n(failedShown.length) })}
                          </Button>
                        )}
                        <Button variant={chosen.length === 0 ? 'secondary' : 'danger'} size="sm" className={failedShown.length > 0 ? undefined : 'ms-auto'} disabled={chosen.length === 0} onClick={() => setConfirmOpen(true)}>
                          {t('it.fp.lv.removeSelected', { n: n(chosen.length) })}
                        </Button>
                      </div>
                    )}
                    <LeaverTable
                      // Another section or another filter starts again from its first page.
                      key={`${tab}|${Object.values(filters).join('|')}`}
                      rows={inTab(tab)}
                      group={tab}
                      picked={picked}
                      onPick={pick}
                      canManage={canManage}
                      t={t}
                      locale={locale}
                      onRetry={(id) => void act(id, () => retry.mutateAsync(id), 'it.fp.lv.toast.retried')}
                      onClearHold={(id) => void act(id, () => skip.mutateAsync({ id, on: false }), 'it.fp.lv.toast.holdCleared')}
                      retrying={(id) => busyId === id}
                      adminSteps={adminSteps}
                      onRemoveAdmin={canManage ? setAdminRow : null}
                      checkedAt={data.checkedAt}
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
              <PropImg art={art} name="memoryCard" size={46} />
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
              {data === undefined ? (
                <SkelRows rows={2} tabs={2} />
              ) : (
                <section className="fpo-panel fps-console fpx overflow-hidden">
                  <QueueBoard
                    cards={cards}
                    canManage={canManage}
                    onStop={(machines) => setStopping(machines.map((m) => m.machineKey))}
                    onRetry={(c) => void askRetry(c.failed, c.name)}
                    t={t}
                    locale={locale}
                  />
                  <PolicyStrip
                    check={data}
                    t={t}
                    locale={locale}
                    onOpen={canManage ? () => setPolicyOpen(true) : null}
                    onDryRun={canManage ? () => void runDry() : null}
                    dryRunning={dryRun.isPending}
                  />
                  {report !== null && <DryRunReport report={report} t={t} locale={locale} />}
                  <div className="lv-tabs flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[color:var(--ln)] px-4 pt-2">
                    <FpTabs value={rtab} onChange={setRtab} items={rtabs} label={t('it.fp.lv.step3')} idBase="fp-lv-r" />
                    <SearchInput
                      value={person}
                      onChange={setPerson}
                      placeholder={t('it.fp.lv.findPerson')}
                      ariaLabel={t('it.fp.lv.findPerson')}
                      className="mb-2 w-full sm:w-64"
                    />
                  </div>
                  {searched && found.isError && (
                    <p className="fp-box mx-4 my-3 flex flex-wrap items-center gap-3 rounded-lg px-3 py-2 text-[13px]" data-t="bad" role="alert">
                      {t('it.fp.lv.findFailed')}
                      <Button variant="secondary" size="sm" loading={found.isFetching} onClick={() => void found.refetch()}>
                        {t('common.retry')}
                      </Button>
                    </p>
                  )}
                  <div role="tabpanel" id={panelId('fp-lv-r', rtab)} aria-labelledby={tabId('fp-lv-r', rtab)}>
                    <RemovalTable
                      key={`${rtab}|${person}`}
                      removals={listed(rtab === 'history')}
                      search={!searched ? null : found.isError ? 'failed' : found.isFetching ? 'looking' : 'over'}
                      known={known}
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
      <StopDialog
        machines={toStop}
        onClose={() => setStopping(null)}
        onConfirm={() => {
          if (stopping !== null) void stopNow([...stopping]);
        }}
        busy={stop.isPending}
        t={t}
        locale={locale}
      />
      <RetryDialog
        ask={retryAsk}
        onClose={() => setRetryAsk(null)}
        onConfirm={(ids) => void retryAll(ids)}
        busy={retryFailed.isPending}
        t={t}
        locale={locale}
      />
      <ConfirmRemoveAdmin
        row={adminRow}
        stop={adminStop}
        onlyAdmin={onlyAdmin}
        checking={adminMachine.isFetching && adminOn === null}
        onClose={() => setAdminRow(null)}
        onConfirm={() => {
          if (adminRow !== null) void dropAdmin(adminRow);
        }}
        onOpenMachine={() => {
          if (adminRow !== null) navigate(`/it/fingerprint-machines/${encodeURIComponent(adminRow.machineKey)}`);
        }}
        busy={adminRow !== null && presses.pressing(`admin:${adminRow.rowKey}`)}
        t={t}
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
