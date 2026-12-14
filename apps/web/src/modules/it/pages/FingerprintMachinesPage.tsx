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
import { Link, useSearchParams } from 'react-router-dom';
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
import { attentionFor, since, useNow, usePrefersReducedMotion } from '../components/fp-board';
import {
  Finder,
  FleetNumbers,
  FpsButton,
  LINK_BUTTON,
  IssueList,
  Led,
  SignalLog,
  SignalStyles,
  laneId,
  type Lane,
} from '../components/fp-signal';
import { DataFlow } from '../components/fp-flow';
import { cooldownText } from '../lib/fp-sync';
import { commandNote } from '../lib/fp-delete-finger';
import { MemoryChart } from '../components/fp-memory';
import { BranchRows, MachinePanel } from '../components/fp-branches';

// ── The page ─────────────────────────────────────────────────────────────────────────────────────

type T = ReturnType<typeof useT>;
type StatusFilter = 'all' | 'online' | 'offline';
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
  const can = useCan();
  const reduceMotion = usePrefersReducedMotion();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const fleet = useFleet();
  const activity = useActivity();
  const thumbs = useThumbnails();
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

  const branchFilter = params.get('branch') ?? '';
  const statusFilter: StatusFilter =
    params.get('status') === 'online'
      ? 'online'
      : params.get('status') === 'offline'
        ? 'offline'
        : 'all';
  const setFilter = (key: 'branch' | 'status', value: string) => {
    const next = new URLSearchParams(params);
    if (value === '' || value === 'all') next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const machines = fleet.data?.machines ?? NO_MACHINES;
  const servers = fleet.data?.servers ?? NO_SERVERS;
  const canMove = can(IT_FP_TRANSFER) && fleet.data?.transfersAvailable === true;
  const canOperate = can(IT_FP_OPERATE);
  const canManage = can(IT_FP_MANAGE);
  const online = machines.filter((m) => machineState(m).online);
  const why = (m: ItFpMachineDto) => offlineLine(m, t, locale);
  const issues = attentionFor(machines, servers, why, t, locale);

  // One block per ECMS branch, plus a server not filed under one, by its own name.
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
      lane(
        branchKey(m.branch, m.serverId),
        branchLabel(m.branch, m.serverName, locale),
      ).machines.push(m);
    for (const l of map.values())
      l.machines.sort(
        (a, b) =>
          Number(machineState(b).online) - Number(machineState(a).online) ||
          a.name.localeCompare(b.name),
      );
    // Branches that answer first; a silent one sinks to the bottom, where it is still seen.
    return [...map.values()].sort(
      (a, b) =>
        Number(b.servers.some((s) => s.online)) - Number(a.servers.some((s) => s.online)) ||
        a.label.localeCompare(b.label),
    );
  }, [machines, servers, locale]);

  const matches = (m: ItFpMachineDto) =>
    statusFilter === 'all' || machineState(m).online === (statusFilter === 'online');
  const shownLanes = lanes
    .filter((l) => branchFilter === '' || l.key === branchFilter)
    .map((l) => ({ ...l, machines: l.machines.filter(matches) }))
    .filter((l) => l.machines.length > 0 || statusFilter === 'all');
  const countIn = (f: StatusFilter) =>
    machines.filter((m) => f === 'all' || machineState(m).online === (f === 'online')).length;
  const lanesLive = lanes.filter((l) => l.servers.some((s) => s.online)).length;

  // Requests still on their way to a machine: shown on the log button.
  const openCount = (activity.data?.commands ?? []).filter((c) =>
    ['waiting', 'sent', 'queued', 'running'].includes(c.status),
  ).length;
  const presses = usePresses();
  const run = async (kind: 'sync' | 'set_time', m: ItFpMachineDto) => {
    try {
      await presses.press(`${kind}:${m.key}`, () =>
        command.mutateAsync({ kind, machineKey: m.key }),
      );
      toast.success(t('it.fp.toast.queued'), t('it.fp.toast.queuedHint', { machine: m.name }));
    } catch (e) {
      toastFailure(e, t, locale);
    }
  };

  if (fleet.isError) {
    return (
      <PageContainer>
        <ErrorState error={fleet.error} onRetry={() => void fleet.refetch()} />
      </PageContainer>
    );
  }

  const loading = fleet.isLoading;
  const totals = fleet.data?.totals;

  return (
    <PageContainer>
      <FpStyles />
      <SignalStyles />
      <div className="fps">
        <div className="fps-console shadow-card">
          {/* ── 1. The hero: where we are, whether everything answers, one search, the two things you add ── */}
          <header className="fps-hero">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="fps-crumb">
                  <Link to="/it">{t('it.module.title')}</Link> <span aria-hidden>/</span>{' '}
                  {t('it.fp.title')}
                </p>
                <h1 className="fps-title mt-1">{t('it.fp.sig.network')}</h1>
              </div>
              <div className="flex flex-wrap gap-2">
                <FpsButton
                  icon={<HistoryIcon className="h-4 w-4" />}
                  onClick={() => setLogOpen(true)}
                >
                  {t('it.fp.log.open')}
                  {openCount > 0 && (
                    <span className="fps-mono ms-1 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                      {fmt(openCount)}
                    </span>
                  )}
                </FpsButton>
                {/* A LINK, not a button: it goes somewhere, so the browser's own middle-click,
                    «open in new tab» and focus ring all work. ECMS's secondary button look. */}
                <Link to="/it/fingerprint-machines/leavers" className={cn(LINK_BUTTON, 'h-9 px-3.5')}>
                  <UsersIcon className="h-4 w-4" />
                  {t('it.fp.lv.open')}
                </Link>
                {canMove && (
                  <FpsButton
                    icon={<SwapIcon className="h-4 w-4" />}
                    onClick={() => setMoveOpen(true)}
                  >
                    {t('it.fp.move.open')}
                  </FpsButton>
                )}
                {canManage && (
                  <FpsButton
                    solid
                    icon={<PlusIcon className="h-4 w-4" />}
                    onClick={() => openAdd(null)}
                  >
                    {t('it.fp.addMachine.open')}
                  </FpsButton>
                )}
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="fps-headline" role="status">
                  <Led
                    s={
                      machines.length === 0
                        ? 'idle'
                        : issues.length === 0
                          ? 'live'
                          : online.length === 0
                            ? 'down'
                            : 'busy'
                    }
                    ping
                  />
                  <span>
                    {loading
                      ? '…'
                      : machines.length === 0
                        ? t('it.fp.sig.noneYet')
                        : issues.length === 0
                          ? t('it.fp.hero.allGood')
                          : t('it.fp.hero.issues', { n: fmt(issues.length) })}
                  </span>
                </p>
                <p className="fps-dim mt-1.5 text-[13.5px]">
                  {loading
                    ? '…'
                    : t('it.fp.sig.answering', {
                        live: fmt(online.length),
                        total: fmt(machines.length),
                      })}
                  {fleet.data && (
                    <span className="fps-faint">
                      {' '}
                      ·{' '}
                      {t('it.fp.sig.updated', {
                        ago: since(fleet.data.generatedAt, now, t, locale) ?? '',
                      })}
                    </span>
                  )}
                </p>
              </div>
              <Finder
                machines={machines}
                canCopy={canMove}
                onCopy={setCopyFrom}
                onFound={setFound}
                t={t}
                locale={locale}
              />
            </div>
          </header>
          <FleetNumbers
            live={online.length}
            total={machines.length}
            lanesLive={lanesLive}
            lanes={lanes.length}
            people={totals?.people ?? 0}
            admins={totals?.admins ?? 0}
            t={t}
            locale={locale}
          />

          {/* ── 2. The network: ECMS on top, a line down to every branch, every machine in its branch ── */}
          <section aria-labelledby="fps-net-title">
            <div className="fps-ticker">
              <h2 id="fps-net-title" className="fps-label">
                {t('it.fp.board.title')}
              </h2>
              <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
                <select
                  className="fps-select"
                  value={branchFilter}
                  onChange={(e) => setFilter('branch', e.target.value)}
                  aria-label={t('it.fp.filter.branch')}
                >
                  <option value="">{t('it.fp.filter.allBranches')}</option>
                  {lanes.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <div className="fps-seg" role="group" aria-label={t('it.fp.filter.status')}>
                  {(['all', 'online', 'offline'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={statusFilter === f}
                      onClick={() => setFilter('status', f)}
                    >
                      {t(`it.fp.filter.${f}`)}
                      <span className="fps-mono opacity-70">{fmt(countIn(f))}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {loading ? (
              <div className="space-y-4 p-6" aria-hidden>
                <span className="fps-skel block h-12 w-56" />
                {[0, 1].map((i) => (
                  <span key={i} className="fps-skel ms-10 block h-36" />
                ))}
              </div>
            ) : shownLanes.length === 0 ? (
              <div className="grid place-items-center gap-3 px-6 py-16 text-center">
                <p className="max-w-xl text-[15px] font-semibold">
                  {machines.length === 0 && servers.length === 0
                    ? t('it.fp.empty')
                    : t('it.fp.list.none')}
                </p>
                {machines.length > 0 ? (
                  <FpsButton
                    small
                    onClick={() => setParams(new URLSearchParams(), { replace: true })}
                  >
                    {t('it.fp.list.clear')}
                  </FpsButton>
                ) : (
                  canManage && (
                    <FpsButton
                      small
                      solid
                      icon={<PlusIcon className="h-4 w-4" />}
                      onClick={() => openAdd(null)}
                    >
                      {t('it.fp.addMachine.open')}
                    </FpsButton>
                  )
                )}
              </div>
            ) : (
              <>
                <DataFlow
                  lanes={shownLanes}
                  onBranch={(key) => {
                    // To the branch's block, and the keyboard with it: the next Tab is that branch's.
                    const block = document.getElementById(laneId(key));
                    block?.scrollIntoView({
                      behavior: reduceMotion ? 'auto' : 'smooth',
                      block: 'start',
                    });
                    block?.focus({ preventScroll: true });
                  }}
                  t={t}
                  locale={locale}
                />
                <BranchRows
                  lanes={shownLanes}
                  thumbs={thumbs}
                  lightOf={stateLight}
                  found={found}
                  now={now}
                  canManage={canManage}
                  onOpen={(m) => setOpened(m.key)}
                  onAdd={(s) => openAdd(s.serverId)}
                  onLink={setLinking}
                  onSchedule={setScheduling}
                  t={t}
                  locale={locale}
                />
              </>
            )}
          </section>

          {/* ── 3. What to fix (only when there is something), beside how full the machines are.
                 The log opens from the hero. ── */}
          <div className={cn('grid gap-px bg-[var(--l)]', issues.length > 0 && 'lg:grid-cols-2')}>
            {issues.length > 0 && (
              <section className="fps-sec bg-[var(--s)]" aria-labelledby="fps-needs-title">
                <h2 id="fps-needs-title" className="fps-label mb-2">
                  {t('it.fp.sig.needs')} <span className="fps-mono">· {fmt(issues.length)}</span>
                </h2>
                <IssueList
                  items={issues}
                  canOperate={canOperate}
                  canManage={canManage}
                  pressing={presses.pressing}
                  onSync={(m) => void run('sync', m)}
                  onClock={(m) => void run('set_time', m)}
                  onLink={setLinking}
                  now={now}
                  t={t}
                  locale={locale}
                />
              </section>
            )}
            <section className="bg-[var(--s)]" aria-label={t('it.fp.mem.title')}>
              <MemoryChart
                machines={machines}
                onOpen={(m) => setOpened(m.key)}
                t={t}
                locale={locale}
              />
            </section>
          </div>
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
          <SignalLog
            commands={activity.data?.commands ?? []}
            transfers={activity.data?.transfers ?? []}
            limit={100}
            t={t}
            locale={locale}
          />
        </div>
      </SideLayer>
      <AddMachineDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        servers={servers}
        initialServerId={addTo}
        locale={locale}
        t={t}
      />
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
                await command.mutateAsync({
                  kind: 'update_machine',
                  machineKey: x.key,
                  params: { machineName: name },
                });
                toast.success(
                  t('it.fp.panel.renamed'),
                  t('it.fp.toast.queuedHint', { machine: x.name }),
                );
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
  const [toKey, setToKey] = useState('');
  const hits = usePeopleSearch(search);
  const transfer = useFleetTransfer();
  const from = picked ?? preset;

  const close = () => {
    setSearch('');
    setPicked(null);
    setToKey('');
    onClose();
  };
  const targets =
    into !== null
      ? [into]
      : machines.filter((m) => from !== null && m.key !== from.machineKey && m.enabled);
  const target = into ?? targets.find((m) => m.key === toKey) ?? null;
  // Copying into a machine: the people already on it are not offered.
  const found = (hits.data ?? []).filter((h) => into === null || h.machineKey !== into.key);
  const mismatch =
    target !== null &&
    from !== null &&
    target.fpVersion !== null &&
    from.fpVersion !== null &&
    target.fpVersion !== from.fpVersion;

  const submit = async () => {
    if (from === null || target === null) return;
    try {
      await transfer.mutateAsync({
        fromMachineKey: from.machineKey,
        toMachineKey: target.key,
        userId: from.id,
      });
      toast.success(
        t('it.fp.move.started'),
        t('it.fp.move.startedHint', {
          name: from.name ?? t('it.fp.idOf', { id: from.id }),
          machine: target.name,
        }),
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
      title={
        into !== null ? t('it.fp.move.intoTitle', { machine: into.name }) : t('it.fp.move.title')
      }
      description={t('it.fp.move.description')}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {t('it.fp.cancel')}
          </Button>
          <Button
            loading={transfer.isPending}
            disabled={from === null || target === null || mismatch || !target.serverOnline}
            onClick={() => void submit()}
          >
            <SwapIcon className="h-4 w-4" />
            {t('it.fp.move.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <section>
          <h4 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
            {t('it.fp.move.step1')}
          </h4>
          {from !== null ? (
            <div className="flex items-center justify-between rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 dark:border-brand-800 dark:bg-brand-950/50">
              <div className="min-w-0 text-sm">
                <div className="font-medium text-slate-800 dark:text-slate-100">
                  {from.name ?? t('it.fp.noName')}{' '}
                  <span className="font-figures text-xs text-slate-500" dir="ltr">
                    ID {from.id}
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  {from.machineName} · {branchLabel(from.branch, from.serverName, locale)}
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
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder={t('it.fp.move.searchPlaceholder')}
              />
              <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {found.map((h) => (
                  <li key={`${h.machineKey}/${h.id}`}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start hover:bg-slate-50 dark:hover:bg-slate-800"
                      onClick={() => setPicked(h)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-slate-800 dark:text-slate-100">
                          {h.name ?? t('it.fp.noName')}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {h.machineName} · {branchLabel(h.branch, h.serverName, locale)}
                        </span>
                      </span>
                      <span className="font-figures text-xs text-slate-500" dir="ltr">
                        ID {h.id}
                      </span>
                    </button>
                  </li>
                ))}
                {search.trim().length >= 2 && hits.data !== undefined && found.length === 0 && (
                  <li className="px-3 py-2 text-sm text-slate-500">{t('it.fp.people.none')}</li>
                )}
                {search.trim().length < 2 && (
                  <li className="px-3 py-2 text-sm text-slate-500">{t('it.fp.move.searchHint')}</li>
                )}
              </ul>
            </>
          )}
        </section>

        <section>
          <h4 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
            {t('it.fp.move.step2')}
          </h4>
          <div className="grid gap-2 sm:grid-cols-2">
            {targets.map((m) => {
              const differs =
                from?.fpVersion != null && m.fpVersion != null && m.fpVersion !== from.fpVersion;
              return (
                <button
                  key={m.key}
                  type="button"
                  disabled={differs || !m.serverOnline}
                  aria-pressed={target?.key === m.key}
                  onClick={() => setToKey(m.key)}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                    target?.key === m.key
                      ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-950/50'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800',
                  )}
                >
                  <div className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                    {m.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {branchLabel(m.branch, m.serverName, locale)} · <span dir="ltr">{m.ip}</span>
                  </div>
                  {differs && (
                    <div className="mt-1 text-xs text-red-600">
                      {t('it.fp.move.otherAlgorithm', { v: String(m.fpVersion ?? '?') })}
                    </div>
                  )}
                  {!m.serverOnline && (
                    <div className="mt-1 text-xs text-red-600">{t('it.fp.state.offline')}</div>
                  )}
                </button>
              );
            })}
            {from === null && into === null && (
              <p className="text-sm text-slate-500">{t('it.fp.move.pickPersonFirst')}</p>
            )}
          </div>
        </section>

        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          {t('it.fp.move.safety')}
        </p>
      </div>
    </Dialog>
  );
};
