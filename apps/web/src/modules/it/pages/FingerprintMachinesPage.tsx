// `/it/fingerprint-machines` — «شبكة أجهزة البصمة»: every fingerprint machine on every branch server.
//
// Owner's layout (2026-11-29): «the dashboards, then all the machines, with a filter to see only the
// machines of one branch (Sharouk), and which are connected right now and which are not … recent
// activity down». Monitoring only: opening a machine goes to its own page, where everything about
// that one machine is done.
//
// 2026-11-30, last word: «giga classic … all of the components connected, not separate … make something
// unique». The page is one console in the «Signal» language (components/fp-signal.tsx): a rail with one
// search for people and machines, the network drawn as ECMS's bus with a line per branch and a stop per
// machine, an inspector beside it for whatever is picked, and the log under both — all sharing edges.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  IT_FP_MANAGE,
  IT_FP_OPERATE,
  IT_FP_TRANSFER,
  type ItFpCommandDto,
  type ItFpMachineDto,
  type ItFpPersonHitDto,
  type ItFpServerDto,
  type ItFpTransferDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { StatusBadge } from '../../../shared/ui/Badge';
import { Dialog } from '../../../shared/ui/Dialog';
import { Field, Input, Select } from '../../../shared/ui/form';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { HistoryIcon, PlusIcon, SwapIcon, UsersIcon } from '../../../shared/ui/icons';
import { SideLayer } from '../../../shared/ui/SideLayer';
import { cn } from '../../../shared/lib/cn';
import { formatDateTime, formatNumber, toReaderNumeral } from '../../../shared/lib/format';
import {
  useActivity,
  useAddMachine,
  useFleet,
  useFleetCommand,
  usePresses,
  useFleetTransfer,
  usePeopleSearch,
} from '../api/fingerprint-fleet-api';
import {
  machineState,
  stateLight,
  type MachineLight,
} from '../components/terminal3d/machine-light';
import { FpStyles, FpTabs, panelId, tabId } from '../components/fp-ui';
import { LinkDialog } from '../components/FleetOverview';
import { ScheduleDialog } from '../components/fp-schedule';
import { attentionFor, memoryPct, since, useNow, usePrefersReducedMotion } from '../components/fp-board';
import { Finder, FpsButton, SignalLog, SignalStyles, type Lane } from '../components/fp-signal';
import { MachineTable, RoomStyles, useSorted } from '../components/fp-room';
import { ArrowBack, BranchFloor, DockAction, FLOOR_CSS, MainAction, FloorToolbar, StatStrip, Tickets, type Show } from '../components/fp-floor';
import { PropImg, usePropArt } from '../components/fp-props';
import { DataFlow } from '../components/fp-flow';
import { cooldownText } from '../lib/fp-sync';
import { commandNote } from '../lib/fp-delete-finger';
import { MemoryChart } from '../components/fp-memory';
import { MachinePanel } from '../components/fp-branches';

// ── The page ─────────────────────────────────────────────────────────────────────────────────────

type T = ReturnType<typeof useT>;
/** One empty list for every render while the network loads: a fresh `[]` each time would re-run the finder's effect forever. */
const NO_MACHINES: ItFpMachineDto[] = [];
const NO_SERVERS: ItFpServerDto[] = [];

export const machinePath = (key: string): string =>
  `/it/fingerprint-machines/${encodeURIComponent(key)}`;

export const branchLabel = (
  b: ItFpMachineDto['branch'],
  fallback: string,
  locale: Locale,
): string => (b.name === null ? fallback : b.name[locale] || b.name.en || b.name.ar);

const branchKey = (b: ItFpMachineDto['branch'], serverId: string): string =>
  b.id ?? `server:${serverId}`;

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * A refused action's toast: «not yet», with the seconds left, for a sync (or a clock set) that just
 * ended on that machine; otherwise what went wrong.
 */
export const toastFailure = (e: unknown, t: T, locale: Locale): void => {
  const wait = cooldownText(e, t, locale);
  if (wait !== null) toast.warning(t('it.fp.cooldown.title'), wait);
  else toast.error(t('it.fp.toast.failed'), errorText(e));
};

/** The five rendered terminal pictures, or null while rendering / without WebGL. */
export const useThumbnails = (): Record<MachineLight, string> | null => {
  const [thumbs, setThumbs] = useState<Record<MachineLight, string> | null>(null);
  useEffect(() => {
    let live = true;
    void import('../components/terminal3d/thumbnails')
      .then((m) => m.terminalThumbnails())
      .then((r) => live && setThumbs(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return thumbs;
};

/** Why an offline machine is offline, in a sentence. */
export const offlineLine = (m: ItFpMachineDto, t: T, locale: Locale): string | null => {
  const s = machineState(m);
  if (s.online) return null;
  if (s.reason === 'server')
    return t('it.fp.reason.server', { at: formatDateTime(m.lastReportAt, locale) });
  return t(`it.fp.reason.${s.reason}`);
};

export const FingerprintMachinesPage = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const can = useCan();
  const reduceMotion = usePrefersReducedMotion();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const fleet = useFleet();
  const activity = useActivity();
  const thumbs = useThumbnails();
  const { art } = usePropArt();
  const command = useFleetCommand();
  const now = useNow(5000);
  const [params, setParams] = useSearchParams();
  const [addOpen, setAddOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  // The machine opened in the side panel (by key, so it stays live as reports arrive).
  const [opened, setOpened] = useState<string | null>(null);
  // The branch server whose «+ Add machine» was pressed (null: pick it in the dialog).
  const [addTo, setAddTo] = useState<string | null>(null);
  const openAdd = (serverId: string | null) => {
    setAddTo(serverId);
    setAddOpen(true);
  };
  const [moveOpen, setMoveOpen] = useState(false);
  const [copyFrom, setCopyFrom] = useState<ItFpPersonHitDto | null>(null);
  const [linking, setLinking] = useState<ItFpServerDto | null>(null);
  const [scheduling, setScheduling] = useState<ItFpServerDto | null>(null);
  const [found, setFound] = useState<Set<string> | null>(null);
  const fmt = (n: number) => formatNumber(n, locale);

  // Every filter lives in the address, so a filtered view can be shared and survives a refresh.
  const q = params.get('q') ?? '';
  const branch = params.get('branch') ?? '';
  const showParam = params.get('show');
  const show: Show = showParam === 'problems' || showParam === 'offline' || showParam === 'full' ? showParam : 'all';
  const layout: 'floor' | 'list' = params.get('layout') === 'list' ? 'list' : 'floor';
  const setP = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === 'all' || (k === 'layout' && v === 'floor')) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const clearAll = () => setParams(new URLSearchParams(), { replace: true });

  const machines = fleet.data?.machines ?? NO_MACHINES;
  const servers = fleet.data?.servers ?? NO_SERVERS;
  const canMove = can(IT_FP_TRANSFER) && fleet.data?.transfersAvailable === true;
  const canOperate = can(IT_FP_OPERATE);
  const canManage = can(IT_FP_MANAGE);
  const online = machines.filter((m) => machineState(m).online);
  const why = (m: ItFpMachineDto) => offlineLine(m, t, locale);
  const issues = attentionFor(machines, servers, why, t, locale);
  const needsLook = new Set(issues.flatMap((i) => (i.machine ? [i.machine.key] : [])));
  const isFull = (m: ItFpMachineDto) => (memoryPct(m) ?? 0) >= 80;

  // One floor per ECMS branch, plus a server not filed under one, by its own name.
  const lanes = useMemo((): Lane[] => {
    const map = new Map<string, Lane>();
    const lane = (key: string, label: string) => {
      const have = map.get(key);
      if (have) return have;
      const fresh: Lane = { key, label, servers: [], machines: [] };
      map.set(key, fresh);
      return fresh;
    };
    for (const s of servers)
      lane(branchKey(s.branch, s.serverId), branchLabel(s.branch, s.name, locale)).servers.push(s);
    for (const m of machines)
      lane(branchKey(m.branch, m.serverId), branchLabel(m.branch, m.serverName, locale)).machines.push(m);
    for (const l of map.values())
      l.machines.sort((a, b) => Number(machineState(b).online) - Number(machineState(a).online) || a.name.localeCompare(b.name));
    // Branches that answer first; a silent one sinks to the bottom, where it is still seen.
    return [...map.values()].sort(
      (a, b) => Number(b.servers.some((s) => s.online)) - Number(a.servers.some((s) => s.online)) || a.label.localeCompare(b.label),
    );
  }, [machines, servers, locale]);

  const laneOf = (m: ItFpMachineDto) => branchKey(m.branch, m.serverId);
  const ql = q.trim().toLowerCase();
  const base = (m: ItFpMachineDto) =>
    (branch === '' || laneOf(m) === branch) &&
    (ql === '' || [m.name, m.ip, m.model ?? '', m.serial ?? ''].some((v) => v.toLowerCase().includes(ql)));
  const showOk: Record<Show, (m: ItFpMachineDto) => boolean> = {
    all: () => true,
    problems: (m) => needsLook.has(m.key),
    offline: (m) => !machineState(m).online,
    full: isFull,
  };
  const pool = machines.filter(base);
  const counts: Record<Show, number> = {
    all: pool.length,
    problems: pool.filter(showOk.problems).length,
    offline: pool.filter(showOk.offline).length,
    full: pool.filter(showOk.full).length,
  };
  const shown = pool.filter(showOk[show]);
  const shownKeys = new Set(shown.map((m) => m.key));
  const floors = lanes
    .filter((l) => branch === '' || l.key === branch)
    .map((l) => ({ lane: l, machines: l.machines.filter((m) => shownKeys.has(m.key)) }))
    .filter((g) => g.machines.length > 0 || (ql === '' && show === 'all'));
  const listed = useSorted(shown, 'branch');
  const lanesLive = lanes.filter((l) => l.servers.some((s) => s.online)).length;

  // Requests still on their way to a machine: shown on the log button.
  const openCount = (activity.data?.commands ?? []).filter((c) => ['waiting', 'sent', 'queued', 'running'].includes(c.status)).length;
  const presses = usePresses();
  const run = async (kind: 'sync' | 'set_time', m: ItFpMachineDto) => {
    try {
      await presses.press(`${kind}:${m.key}`, () => command.mutateAsync({ kind, machineKey: m.key }));
      toast.success(t('it.fp.toast.queued'), t('it.fp.toast.queuedHint', { machine: m.name }));
    } catch (e) {
      toastFailure(e, t, locale);
    }
  };

  const loading = fleet.isLoading;
  const totals = fleet.data?.totals;
  const health: 'ok' | 'warn' | 'bad' = issues.length === 0 ? 'ok' : online.length === 0 && machines.length > 0 ? 'bad' : 'warn';
  const toFloors = () =>
    document.getElementById('fpo-floors')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  const showAndGo = (s: Show) => {
    setP({ show: show === s ? 'all' : s });
    toFloors();
  };
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/it');
  };

  return (
    <PageContainer>
      <FpStyles />
      <SignalStyles />
      <RoomStyles />
      <style>{FLOOR_CSS}</style>
      <div>
        <div className="fps fpo">
          {/* ── The way back, the name, and whether everything answers ── */}
          <header className="fpo-bar">
            <button type="button" className="fpo-back" onClick={goBack}>
              <ArrowBack />
              {t('it.module.title')}
            </button>
            <div className="min-w-0 flex-1 basis-64">
              <h1 className="fpo-h1">{t('it.fp.sig.network')}</h1>
              <p className="fpo-live" role="status">
                <span className="fpo-dot" data-s={health} aria-hidden />
                {loading
                  ? '…'
                  : machines.length === 0
                    ? t('it.fp.sig.noneYet')
                    : `${t('it.fp.sig.answering', { live: fmt(online.length), total: fmt(machines.length) })}${
                        fleet.data ? ` · ${t('it.fp.sig.updated', { ago: since(fleet.data.generatedAt, now, t, locale) ?? '' })}` : ''
                      }`}
              </p>
            </div>
            <div className="fpo-actions">
              <nav className="fpo-dock" aria-label={t('it.fp.o.actions')}>
                <DockAction icon={<HistoryIcon />} label={t('it.fp.log.open')} badge={openCount > 0 ? fmt(openCount) : null} onClick={() => setLogOpen(true)} />
                <DockAction icon={<UsersIcon />} label={t('it.fp.lv.open')} to="/it/fingerprint-machines/leavers" />
                {canMove && <DockAction icon={<SwapIcon />} label={t('it.fp.move.open')} onClick={() => setMoveOpen(true)} />}
              </nav>
              {canManage && <MainAction icon={<PlusIcon />} label={t('it.fp.addMachine.open')} onClick={() => openAdd(null)} />}
            </div>
          </header>

          {fleet.isError ? (
            <div className="fpo-panel p-4">
              <ErrorState error={fleet.error} onRetry={() => void fleet.refetch()} />
            </div>
          ) : (
            <div className="space-y-4">
              {/* ── The instruments: real objects, one number each; the pressable ones filter ── */}
              <StatStrip
                art={art}
                locale={locale}
                items={[
                  {
                    id: 'machines',
                    prop: 'server',
                    src: thumbs ? thumbs[online.length === 0 && machines.length > 0 ? 'offline' : 'online'] : null,
                    label: t('it.fp.x.kpi.online'),
                    value: online.length,
                    of: machines.length,
                    tone: online.length === machines.length ? 'ok' : online.length === 0 && machines.length > 0 ? 'bad' : 'warn',
                    hint: t('it.fp.o.tapOffline'),
                    pressed: show === 'offline',
                    onPress: () => showAndGo('offline'),
                  },
                  {
                    id: 'branches',
                    prop: lanesLive === lanes.length ? 'building' : 'buildingDark',
                    label: t('it.fp.x.kpi.branches'),
                    value: lanesLive,
                    of: lanes.length,
                    tone: lanesLive === lanes.length ? 'ok' : 'warn',
                    hint: lanes.filter((l) => !l.servers.some((s) => s.online)).map((l) => l.label).join(' · ') || t('it.fp.hero.allGood'),
                  },
                  {
                    id: 'people',
                    prop: 'people',
                    label: t('it.fp.x.kpi.people'),
                    value: totals?.people ?? 0,
                    tone: 'plain',
                    hint: t('it.fp.x.kpi.peopleHint', { n: fmt(totals?.admins ?? 0) }),
                  },
                  {
                    id: 'full',
                    prop: 'hardDisk',
                    label: t('it.fp.x.kpi.full'),
                    value: machines.filter(isFull).length,
                    tone: machines.some(isFull) ? 'warn' : 'ok',
                    hint: t('it.fp.x.kpi.fullHint'),
                    pressed: show === 'full',
                    onPress: () => showAndGo('full'),
                  },
                  {
                    id: 'problems',
                    prop: needsLook.size > 0 ? 'beacon' : 'beaconCalm',
                    label: t('it.fp.x.kpi.attention'),
                    value: needsLook.size,
                    tone: needsLook.size > 0 ? 'bad' : 'ok',
                    hint: t('it.fp.x.kpi.attentionHint'),
                    pressed: show === 'problems',
                    onPress: () => showAndGo('problems'),
                  },
                ]}
              />

              {/* ── How the data travels (the diagram the owner kept), with the real objects ── */}
              <section className="fpo-panel" aria-labelledby="fpo-flow-title">
                <div className="flex flex-wrap items-center gap-3 px-5 pt-4">
                  <h2 id="fpo-flow-title" className="fpo-h2">
                    {t('it.fp.x.flowTitle')}
                  </h2>
                  <div className="ms-auto">
                    <Finder machines={machines} canCopy={canMove} onCopy={setCopyFrom} onFound={setFound} t={t} locale={locale} />
                  </div>
                </div>
                {loading ? (
                  <span className="fps-skel m-6 block h-72" aria-hidden />
                ) : lanes.length > 0 ? (
                  <DataFlow
                    lanes={lanes}
                    onBranch={(key) => {
                      setP({ branch: key });
                      toFloors();
                    }}
                    t={t}
                    locale={locale}
                  />
                ) : null}
              </section>

              {/* ── What needs a person, as tickets with the one action that fixes each ── */}
              {!loading && (
                <section className="fpo-panel px-4 py-4" aria-labelledby="fpo-needs-title">
                  {issues.length > 0 ? (
                    <>
                      <div className="mb-3 flex items-center gap-3 px-1">
                        <PropImg art={art} name="beacon" size={36} />
                        <h2 id="fpo-needs-title" className="fpo-h2">
                          {t('it.fp.sig.needs')}
                          <span className="fpo-pill fpo-num" data-s="bad">
                            {fmt(issues.length)}
                          </span>
                        </h2>
                      </div>
                      <Tickets
                        issues={issues}
                        art={art}
                        thumbs={thumbs}
                        canOperate={canOperate}
                        canManage={canManage}
                        pressing={presses.pressing}
                        onSync={(m) => void run('sync', m)}
                        onClock={(m) => void run('set_time', m)}
                        onLink={setLinking}
                        t={t}
                      />
                    </>
                  ) : (
                    <div className="fpo-ok">
                      <PropImg art={art} name="beaconCalm" size={44} />
                      <h2 id="fpo-needs-title" className="fpo-h2">
                        {t('it.fp.x.allGood')}
                      </h2>
                    </div>
                  )}
                </section>
              )}

              {/* ── Every branch as a floor, every machine standing on it ── */}
              <div id="fpo-floors" className="space-y-4" style={{ scrollMarginTop: '1rem' }}>
                <FloorToolbar
                  q={q}
                  onQ={(v) => setP({ q: v })}
                  show={show}
                  onShow={(s) => setP({ show: s })}
                  counts={counts}
                  lanes={lanes}
                  branch={branch}
                  onBranch={(k) => setP({ branch: k })}
                  art={art}
                  shown={shown.length}
                  total={machines.length}
                  t={t}
                  locale={locale}
                  right={
                    <div className="fpo-seg" role="group" aria-label={t('it.fp.o.layout')}>
                      <button type="button" aria-pressed={layout === 'floor'} onClick={() => setP({ layout: 'floor' })}>
                        {t('it.fp.o.layoutFloor')}
                      </button>
                      <button type="button" aria-pressed={layout === 'list'} onClick={() => setP({ layout: 'list' })}>
                        {t('it.fp.o.layoutList')}
                      </button>
                    </div>
                  }
                />

                {loading ? (
                  <div className="fpo-grid" aria-hidden>
                    {[0, 1, 2, 3].map((i) => (
                      <span key={i} className="fps-skel block h-72 rounded-[20px]" />
                    ))}
                  </div>
                ) : shown.length === 0 && floors.every((g) => g.machines.length === 0) && (floors.length === 0 || ql !== '' || show !== 'all') ? (
                  <div className="fpo-panel fpo-empty">
                    <PropImg art={art} name={machines.length === 0 ? 'server' : 'beaconCalm'} size={88} />
                    <p className="max-w-xl text-[15px] font-semibold text-[color:var(--ink)]">
                      {machines.length === 0 && servers.length === 0 ? t('it.fp.empty') : t('it.fp.list.none')}
                    </p>
                    {machines.length > 0 ? (
                      <FpsButton small onClick={clearAll}>
                        {t('it.fp.x.filter.clear')}
                      </FpsButton>
                    ) : (
                      canManage && (
                        <FpsButton small solid icon={<PlusIcon className="h-4 w-4" />} onClick={() => openAdd(null)}>
                          {t('it.fp.addMachine.open')}
                        </FpsButton>
                      )
                    )}
                  </div>
                ) : layout === 'list' ? (
                  <div className="fpo-panel fpx overflow-hidden">
                    <MachineTable
                      groups={null}
                      flat={listed}
                      thumbs={thumbs}
                      found={found}
                      why={why}
                      now={now}
                      canOperate={canOperate}
                      pressing={presses.pressing}
                      onSync={(m) => void run('sync', m)}
                      onPeek={(m) => setOpened(m.key)}
                      t={t}
                      locale={locale}
                    />
                  </div>
                ) : (
                  floors.map((g) => (
                    <BranchFloor
                      key={g.lane.key}
                      lane={g.lane}
                      machines={g.machines}
                      art={art}
                      thumbs={thumbs}
                      found={found}
                      why={why}
                      now={now}
                      canOperate={canOperate}
                      canManage={canManage}
                      pressing={presses.pressing}
                      onSync={(m) => void run('sync', m)}
                      onAdd={openAdd}
                      onSchedule={setScheduling}
                      onLink={setLinking}
                      t={t}
                      locale={locale}
                    />
                  ))
                )}
              </div>

              {/* ── How full the machines are, and what was done last ── */}
              <div className="fpo-cols">
                <section className="fpo-panel" aria-label={t('it.fp.mem.title')}>
                  <div className="flex items-center gap-3 px-5 pt-4">
                    <PropImg art={art} name="hardDisk" size={36} />
                    <h2 className="fpo-h2">{t('it.fp.mem.title')}</h2>
                  </div>
                  <MemoryChart machines={machines} onOpen={(m) => setOpened(m.key)} t={t} locale={locale} />
                </section>
                <section className="fpo-panel" aria-labelledby="fpo-act-title">
                  <div className="flex items-center gap-3 px-5 pt-4">
                    <PropImg art={art} name="monitor" size={36} />
                    <h2 id="fpo-act-title" className="fpo-h2">
                      {t('it.fp.x.activity')}
                    </h2>
                    <button type="button" className="fpx-link ms-auto" onClick={() => setLogOpen(true)}>
                      {t('it.fp.x.seeAll')}
                    </button>
                  </div>
                  <div className="px-2 pb-3">
                    <SignalLog commands={activity.data?.commands ?? []} transfers={activity.data?.transfers ?? []} limit={7} t={t} locale={locale} />
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      </div>

      <SideLayer
        open={logOpen}
        onClose={() => setLogOpen(false)}
        title={t('it.fp.log.open')}
        description={t('it.fp.log.hint')}
        side={locale === 'ar' ? 'left' : 'right'}
        width="lg"
      >
        <div className="fps -mx-1">
          <SignalLog commands={activity.data?.commands ?? []} transfers={activity.data?.transfers ?? []} limit={100} t={t} locale={locale} />
        </div>
      </SideLayer>
      <AddMachineDialog open={addOpen} onClose={() => setAddOpen(false)} servers={servers} initialServerId={addTo} locale={locale} t={t} />
      <MoveDialog
        open={moveOpen || copyFrom !== null}
        onClose={() => {
          setMoveOpen(false);
          setCopyFrom(null);
        }}
        from={copyFrom}
        machines={machines}
        locale={locale}
        t={t}
      />
      <LinkDialog server={linking} onClose={() => setLinking(null)} t={t} locale={locale} />
      <ScheduleDialog server={scheduling} onClose={() => setScheduling(null)} t={t} />
      {(() => {
        const m = opened === null ? null : (machines.find((x) => x.key === opened) ?? null);
        return (
          <MachinePanel
            m={m}
            thumb={m && thumbs ? thumbs[stateLight(m)] : null}
            why={m ? why(m) : null}
            now={now}
            canOperate={canOperate}
            canManage={canManage}
            syncing={m !== null && presses.pressing(`sync:${m.key}`)}
            onSync={(x) => void run('sync', x)}
            onRename={async (x, name) => {
              try {
                await command.mutateAsync({ kind: 'update_machine', machineKey: x.key, params: { machineName: name } });
                toast.success(t('it.fp.panel.renamed'), t('it.fp.toast.queuedHint', { machine: x.name }));
              } catch (e) {
                toast.error(t('it.fp.toast.failed'), errorText(e));
                throw e;
              }
            }}
            onClose={() => setOpened(null)}
            t={t}
            locale={locale}
          />
        );
      })()}
    </PageContainer>
  );
};

// ── Adding a machine ─────────────────────────────────────────────────────────────────────────────

const AddMachineDialog = ({
  open,
  onClose,
  servers,
  initialServerId,
  locale,
  t,
}: {
  open: boolean;
  onClose: () => void;
  servers: ItFpServerDto[];
  /** Opened from a branch's «+ Add machine»: that branch's server is already picked. */
  initialServerId: string | null;
  locale: Locale;
  t: T;
}): JSX.Element => {
  const add = useAddMachine();
  const online = servers.filter((s) => s.online);
  // Adding to a branch server that already answers is the everyday case, so it opens first whenever
  // one does; «a new branch server» (the Setup steps) is the other tab.
  const [tab, setTab] = useState<'new' | 'existing'>(online.length > 0 ? 'existing' : 'new');
  const [serverId, setServerId] = useState('');
  useEffect(() => {
    if (!open) return;
    setServerId(initialServerId ?? (online.length === 1 ? (online[0]?.serverId ?? '') : ''));
    setTab(online.length > 0 ? 'existing' : 'new');
    // Only when it opens: a report arriving while it is open must not undo the person's choice.
  }, [open, initialServerId]);
  const [name, setName] = useState('');
  const [ip, setIp] = useState('');
  const [port, setPort] = useState('4370');
  const [role, setRole] = useState<'attendance' | 'enroll'>('attendance');
  const [keyFrom, setKeyFrom] = useState('');
  const server = online.find((s) => s.serverId === serverId) ?? null;
  const ipOk =
    /^(\d{1,3})(\.\d{1,3}){3}$/.test(ip.trim()) &&
    ip
      .trim()
      .split('.')
      .every((n) => Number(n) <= 255);
  const portN = Number(port);
  const ready =
    server !== null &&
    name.trim().length > 0 &&
    ipOk &&
    Number.isInteger(portN) &&
    portN >= 1 &&
    portN <= 65535;

  const close = () => {
    setName('');
    setIp('');
    setPort('4370');
    setRole('attendance');
    setKeyFrom('');
    onClose();
  };
  const submit = async () => {
    if (!ready) return;
    try {
      await add.mutateAsync({
        serverId: server.serverId,
        name: name.trim(),
        ip: ip.trim(),
        port: portN,
        role,
        commKeyFrom: keyFrom ? Number(keyFrom) : null,
      });
      toast.success(
        t('it.fp.addMachine.sent', { server: server.name }),
        t('it.fp.addMachine.sentHint'),
      );
      close();
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), errorText(e));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      tall
      title={t('it.fp.addMachine.title')}
      footer={
        tab === 'existing' ? (
          <>
            <Button variant="secondary" onClick={close}>
              {t('it.fp.cancel')}
            </Button>
            <Button loading={add.isPending} disabled={!ready} onClick={() => void submit()}>
              {t('it.fp.addMachine.submit')}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={close}>
            {t('it.fp.close')}
          </Button>
        )
      }
    >
      <FpTabs
        idBase="fp-add"
        label={t('it.fp.addMachine.title')}
        value={tab}
        onChange={setTab}
        items={[
          { id: 'existing', label: t('it.fp.addMachine.tabExisting') },
          { id: 'new', label: t('it.fp.addMachine.tabNew') },
        ]}
      />
      <div role="tabpanel" id={panelId('fp-add', tab)} aria-labelledby={tabId('fp-add', tab)}>
        {tab === 'new' ? (
          <ol className="fp-fade mt-5 space-y-5">
            {([1, 2, 3, 4] as const).map((n) => (
              <li key={n} className="flex gap-4">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                  {toReaderNumeral(n, locale)}
                </span>
                <div className="min-w-0 pt-1">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {t(`it.fp.addMachine.step${n}`)}
                  </p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {t(`it.fp.addMachine.step${n}Body`)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        ) : online.length === 0 ? (
          <p className="fp-fade mt-5 text-sm text-slate-600 dark:text-slate-300">
            {t('it.fp.addMachine.noServers')}
          </p>
        ) : (
          <div className="fp-fade mt-5 grid gap-4 sm:grid-cols-2">
            <Field
              label={t('it.fp.addMachine.server')}
              htmlFor="fp-add-server"
              className="sm:col-span-2"
            >
              <Select
                id="fp-add-server"
                value={serverId}
                onChange={(e) => {
                  setServerId(e.target.value);
                  setKeyFrom('');
                }}
              >
                <option value="">{t('it.fp.addMachine.pickServer')}</option>
                {online.map((s) => (
                  <option key={s.serverId} value={s.serverId}>
                    {((b) => (b === s.name ? b : `${s.name} · ${b}`))(
                      branchLabel(s.branch, t('it.fp.servers.unfiled'), locale),
                    )}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('it.fp.addMachine.name')} htmlFor="fp-add-name">
              <Input
                id="fp-add-name"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                placeholder="K40 Pro - Back door"
              />
            </Field>
            <Field label={t('it.fp.addMachine.role')} htmlFor="fp-add-role">
              <Select
                id="fp-add-role"
                value={role}
                onChange={(e) => setRole(e.target.value === 'enroll' ? 'enroll' : 'attendance')}
              >
                <option value="attendance">{t('it.fp.role.attendance')}</option>
                <option value="enroll">{t('it.fp.role.enroll')}</option>
              </Select>
            </Field>
            <Field
              label={t('it.fp.addMachine.ip')}
              htmlFor="fp-add-ip"
              hint={t('it.fp.addMachine.ipHint')}
              error={ip && !ipOk ? t('it.fp.addMachine.ipBad') : undefined}
            >
              <Input
                id="fp-add-ip"
                dir="ltr"
                inputMode="decimal"
                value={ip}
                onChange={(e) => setIp(e.target.value)}
                placeholder="192.168.1.50"
              />
            </Field>
            <Field label={t('it.fp.addMachine.port')} htmlFor="fp-add-port">
              <Input
                id="fp-add-port"
                dir="ltr"
                inputMode="numeric"
                value={port}
                onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
            <Field
              label={t('it.fp.addMachine.commKey')}
              htmlFor="fp-add-key"
              hint={t('it.fp.addMachine.commKeyHint')}
              className="sm:col-span-2"
            >
              <Select
                id="fp-add-key"
                value={keyFrom}
                onChange={(e) => setKeyFrom(e.target.value)}
                disabled={server === null}
              >
                <option value="">{t('it.fp.addMachine.commKeyNone')}</option>
                {(server?.machineChoices ?? []).map((c) => (
                  <option key={c.configId} value={c.configId}>
                    {t('it.fp.addMachine.commKeySame', { name: c.name })}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
      </div>
    </Dialog>
  );
};

// ── What was asked, and how it went ──────────────────────────────────────────────────────────────

const STATUS_TONE: Record<string, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  waiting: 'neutral',
  sent: 'info',
  queued: 'info',
  running: 'warning',
  exporting: 'warning',
  importing: 'warning',
  succeeded: 'success',
  done: 'success',
  failed: 'danger',
  cancelled: 'neutral',
  expired: 'neutral',
};

export const ActivityList = ({
  commands,
  transfers,
  locale,
  t,
  limit = 30,
}: {
  commands: ItFpCommandDto[];
  transfers: ItFpTransferDto[];
  locale: Locale;
  t: T;
  limit?: number;
}): JSX.Element => {
  const rows = [
    ...transfers.map((tr) => ({
      id: `t-${tr.id}`,
      at: tr.createdAt,
      title: t('it.fp.activity.transfer', {
        name: tr.personName ?? t('it.fp.idOf', { id: tr.userId }),
        from: tr.from.machineName,
        to: tr.to.machineName,
      }),
      status: tr.status as string,
      message: tr.message,
      by: tr.requestedBy.name,
    })),
    ...commands
      .filter((c) => c.transferId === null)
      .map((c) => ({
        id: `c-${c.id}`,
        at: c.createdAt,
        title: `${t(`it.fp.kind.${c.kind}`)} · ${c.machineName}${c.userId ? ` · ${c.personName ?? ''} (${t('it.fp.idOf', { id: c.userId })})` : ''}`,
        status: c.status as string,
        message: commandNote(c, t, locale),
        by: c.requestedBy.name,
      })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
  if (rows.length === 0)
    return <p className="px-5 py-4 text-sm text-slate-500">{t('it.fp.activity.none')}</p>;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {rows.map((r) => (
        <li
          key={r.id}
          className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-5 py-3"
        >
          <div className="min-w-0">
            <p className="text-sm text-slate-800 dark:text-slate-100">{r.title}</p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {formatDateTime(r.at, locale)}
              {r.by ? ` · ${r.by}` : ''}
            </p>
            {r.message && (
              <p
                className={cn(
                  'mt-0.5 text-xs',
                  r.status === 'failed'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-600 dark:text-slate-300',
                )}
              >
                {r.message}
              </p>
            )}
          </div>
          <StatusBadge
            tone={STATUS_TONE[r.status] ?? 'neutral'}
            label={t(`it.fp.status.${r.status}`)}
          />
        </li>
      ))}
    </ul>
  );
};

// ── Moving a person to another branch ───────────────────────────────────────────────────────────

export const MoveDialog = ({
  open,
  onClose,
  from: preset,
  to: into = null,
  machines,
  locale,
  t,
}: {
  open: boolean;
  onClose: () => void;
  from: ItFpPersonHitDto | null;
  /**
   * Copy INTO this machine — «copy a user from another branch … easily», opened from that machine's
   * own page: search anyone on any other machine, and the target is already chosen.
   */
  to?: ItFpMachineDto | null;
  machines: ItFpMachineDto[];
  locale: Locale;
  t: T;
}): JSX.Element => {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<ItFpPersonHitDto | null>(null);
  // «needs to select machines»: any number of machines, each copied to on its own.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [sending, setSending] = useState(false);
  const hits = usePeopleSearch(search);
  const transfer = useFleetTransfer();
  const thumbs = useThumbnails();
  const { art } = usePropArt();
  const from = picked ?? preset;
  const fmt = (n: number) => formatNumber(n, locale);

  const close = () => {
    setSearch('');
    setPicked(null);
    setChosen(new Set());
    onClose();
  };

  /** Why a machine cannot receive this person, or null when it can. */
  const blocked = (m: ItFpMachineDto): string | null => {
    if (!m.enabled) return t('it.fp.state.off');
    if (!m.serverOnline) return t('it.fp.state.offline');
    if (from !== null && m.key === from.machineKey) return t('it.fp.mv.theirMachine');
    if (from?.fpVersion != null && m.fpVersion != null && m.fpVersion !== from.fpVersion)
      return t('it.fp.move.otherAlgorithm', { v: m.fpVersion });
    return null;
  };

  // The machines grouped under their branch, the way the network page shows them.
  const groups = useMemo(() => {
    const list = into !== null ? [into] : machines;
    const map = new Map<string, { label: string; online: boolean; machines: ItFpMachineDto[] }>();
    for (const m of list) {
      const key = m.branch.id ?? `srv:${m.serverId}`;
      const g = map.get(key) ?? { label: branchLabel(m.branch, m.serverName, locale), online: false, machines: [] };
      g.machines.push(m);
      g.online ||= m.serverOnline;
      map.set(key, g);
    }
    return [...map.entries()].map(([key, g]) => ({ key, ...g }));
  }, [into, machines, locale]);

  const targets =
    into !== null
      ? blocked(into) === null
        ? [into]
        : []
      : machines.filter((m) => chosen.has(m.key) && blocked(m) === null);
  // Copying into a machine: the people already on it are not offered.
  const found = (hits.data ?? []).filter((h) => into === null || h.machineKey !== into.key);

  const toggle = (key: string) =>
    setChosen((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const toggleBranch = (ms: ItFpMachineDto[]) => {
    const ok = ms.filter((m) => blocked(m) === null).map((m) => m.key);
    setChosen((s) => {
      const all = ok.length > 0 && ok.every((k) => s.has(k));
      const next = new Set(s);
      for (const k of ok) {
        if (all) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const submit = async () => {
    if (from === null || targets.length === 0) return;
    setSending(true);
    let done = 0;
    for (const target of targets) {
      try {
        await transfer.mutateAsync({ fromMachineKey: from.machineKey, toMachineKey: target.key, userId: from.id });
        done += 1;
      } catch (e) {
        toast.error(t('it.fp.mv.failedOn', { machine: target.name }), errorText(e));
      }
    }
    setSending(false);
    if (done > 0) {
      toast.success(
        t('it.fp.move.started'),
        targets.length === 1 && targets[0]
          ? t('it.fp.move.startedHint', { name: from.name ?? t('it.fp.idOf', { id: from.id }), machine: targets[0].name })
          : t('it.fp.mv.startedMany', { name: from.name ?? t('it.fp.idOf', { id: from.id }), n: fmt(done) }),
      );
      close();
    }
  };

  const thumbOf = (m: ItFpMachineDto) => (thumbs ? thumbs[stateLight(m)] : null);
  const fromMachine = from !== null ? machines.find((m) => m.key === from.machineKey) ?? null : null;

  return (
    <Dialog
      open={open}
      onClose={close}
      size="xl"
      tall
      title={into !== null ? t('it.fp.move.intoTitle', { machine: into.name }) : t('it.fp.move.title')}
      description={t('it.fp.move.description')}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {t('it.fp.cancel')}
          </Button>
          <Button loading={sending} disabled={from === null || targets.length === 0} onClick={() => void submit()}>
            <SwapIcon className="h-4 w-4" />
            {targets.length > 1 ? t('it.fp.mv.submitMany', { n: fmt(targets.length) }) : t('it.fp.move.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* ── The journey at a glance: who → which machines ── */}
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-indigo-50/60 p-3 dark:border-slate-700 dark:from-slate-800/60 dark:to-indigo-950/40">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {fromMachine && thumbOf(fromMachine) ? (
              <img src={thumbOf(fromMachine) ?? ''} alt="" className="h-14 w-14 flex-none object-contain" />
            ) : (
              <PropImg art={art} name="people" size={56} />
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('it.fp.mv.from')}</div>
              <div className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">
                {from ? (from.name ?? t('it.fp.noName')) : t('it.fp.mv.nobodyYet')}
              </div>
              {from && (
                <div className="truncate text-xs text-slate-500">
                  <span dir="ltr">ID {from.id}</span> · {from.machineName}
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-none items-center gap-1 text-indigo-500" aria-hidden>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current [animation-delay:.2s]" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current [animation-delay:.4s]" />
            <SwapIcon className="h-5 w-5" />
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
            <div className="min-w-0 text-end">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('it.fp.mv.to')}</div>
              <div className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">
                {targets.length === 0
                  ? t('it.fp.mv.noMachineYet')
                  : targets.length === 1
                    ? targets[0]?.name
                    : t('it.fp.mv.nMachines', { n: fmt(targets.length) })}
              </div>
            </div>
            <div className="flex flex-none -space-x-5 rtl:space-x-reverse">
              {targets.slice(0, 3).map((m) =>
                thumbOf(m) ? <img key={m.key} src={thumbOf(m) ?? ''} alt="" className="h-14 w-14 object-contain drop-shadow" /> : null,
              )}
              {targets.length === 0 && <PropImg art={art} name="building" size={56} />}
            </div>
          </div>
        </div>

        {/* ── 1. Who ── */}
        <section>
          <h4 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-indigo-600 text-xs text-white">1</span>
            {t('it.fp.move.step1').replace(/^1\.\s*/, '')}
          </h4>
          {from !== null ? (
            <div className="flex items-center gap-3 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2.5 dark:border-indigo-800 dark:bg-indigo-950/40">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-indigo-600 text-sm font-bold text-white">
                {(from.name ?? '#').trim().charAt(0)}
              </span>
              <div className="min-w-0 flex-1 text-sm">
                <div className="truncate font-semibold text-slate-800 dark:text-slate-100">{from.name ?? t('it.fp.noName')}</div>
                <div className="truncate text-xs text-slate-500">
                  <span dir="ltr">ID {from.id}</span> · {from.machineName} · {branchLabel(from.branch, from.serverName, locale)}
                </div>
              </div>
              {preset === null && (
                <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>
                  {t('it.fp.move.change')}
                </Button>
              )}
            </div>
          ) : (
            <>
              <SearchInput value={search} onChange={setSearch} placeholder={t('it.fp.move.searchPlaceholder')} />
              {search.trim().length < 2 ? (
                <p className="mt-2 px-1 text-xs text-slate-500">{t('it.fp.move.searchHint')}</p>
              ) : (
                <ul className="mt-2 grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
                  {found.map((h) => (
                    <li key={`${h.machineKey}/${h.id}`}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-start transition hover:border-indigo-400 hover:bg-indigo-50/60 dark:border-slate-700 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/30"
                        onClick={() => setPicked(h)}
                      >
                        <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {(h.name ?? '#').trim().charAt(0)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-100">{h.name ?? t('it.fp.noName')}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {h.machineName} · {branchLabel(h.branch, h.serverName, locale)}
                          </span>
                        </span>
                        <span className="font-figures text-xs text-slate-500" dir="ltr">
                          {h.id}
                        </span>
                      </button>
                    </li>
                  ))}
                  {hits.data !== undefined && found.length === 0 && <li className="px-1 text-sm text-slate-500">{t('it.fp.people.none')}</li>}
                </ul>
              )}
            </>
          )}
        </section>

        {/* ── 2. To which machines: every machine, as itself, under its branch ── */}
        <section>
          <h4 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-indigo-600 text-xs text-white">2</span>
            {t('it.fp.mv.step2')}
            {into === null && <span className="ms-auto text-xs font-medium text-slate-500">{t('it.fp.mv.pickMany')}</span>}
          </h4>
          <div className="space-y-3">
            {groups.map((g) => {
              const ok = g.machines.filter((m) => blocked(m) === null);
              const allOn = ok.length > 0 && ok.every((m) => chosen.has(m.key));
              return (
                <div key={g.key} className="rounded-2xl border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                    <PropImg art={art} name={g.online ? 'building' : 'buildingDark'} size={30} />
                    <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{g.label}</span>
                    <span className="text-xs text-slate-500">{t('it.fp.mv.machinesN', { n: fmt(g.machines.length) })}</span>
                    {into === null && ok.length > 1 && (
                      <button
                        type="button"
                        className="ms-auto rounded-lg px-2 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                        onClick={() => toggleBranch(g.machines)}
                      >
                        {allOn ? t('it.fp.mv.clearBranch') : t('it.fp.mv.allBranch')}
                      </button>
                    )}
                  </div>
                  <div className="grid gap-2 p-2 sm:grid-cols-2 lg:grid-cols-3">
                    {g.machines.map((m) => {
                      const why = blocked(m);
                      const on = into !== null ? why === null : chosen.has(m.key) && why === null;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          disabled={why !== null || into !== null}
                          onClick={() => toggle(m.key)}
                          className={cn(
                            'relative flex items-center gap-2 rounded-xl border p-2 text-start transition',
                            on
                              ? 'border-indigo-500 bg-indigo-50 shadow-[0_0_0_1px] shadow-indigo-500 dark:bg-indigo-950/50'
                              : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:border-indigo-700 dark:hover:bg-slate-800/60',
                            why !== null && 'cursor-not-allowed opacity-55 hover:border-slate-200 hover:bg-transparent',
                          )}
                        >
                          {thumbOf(m) ? (
                            <img src={thumbOf(m) ?? ''} alt="" className="h-14 w-14 flex-none object-contain" />
                          ) : (
                            <span className="h-14 w-14 flex-none rounded-lg bg-slate-100 dark:bg-slate-800" />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{m.name}</span>
                            <span className="block truncate text-xs text-slate-500" dir="ltr">
                              {m.ip}
                            </span>
                            {why !== null ? (
                              <span className="block truncate text-xs font-medium text-rose-600 dark:text-rose-400">{why}</span>
                            ) : (
                              <span className="block text-xs text-slate-500">{t('it.fp.o.peopleN', { n: fmt(m.people) })}</span>
                            )}
                          </span>
                          <span
                            aria-hidden
                            className={cn(
                              'grid h-5 w-5 flex-none place-items-center self-start rounded-md border text-white',
                              on ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300 dark:border-slate-600',
                            )}
                          >
                            {on && (
                              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <p className="flex gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          <span aria-hidden>🔒</span>
          {t('it.fp.move.safety')}
        </p>
      </div>
    </Dialog>
  );
};
