// `/it/fingerprint-machines/:machineKey` — one machine, its own page (2026-11-29: «we will access the
// machine individually, so the records that are displaying are only for this machine … how many
// people on it, how to adjust it, how to enroll, full control: delete a user, make a sync»).
//
// In the «Signal» language of the network map it is opened from (components/fp-signal.tsx, 2026-11-30:
// «all of the components connected … make something unique»): one console — the line from ECMS to this
// machine, its name, state and actions; the machine in 3D beside its readouts; the work in tabs
// (people, add & register, records, activity, settings). Each action is queued in ECMS and carried out
// by the machine's branch server on its next report, a few seconds later.
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  IT_FP_ENROLL_PRESSES,
  IT_FP_MANAGE,
  IT_FP_OPERATE,
  IT_FP_TRANSFER,
  type CreateItFpCommand,
  type ItFpCommandDto,
  type ItFpMachineDto,
  type ItFpPersonHitDto,
  type ItFpServerDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { Badge } from '../../../shared/ui/Badge';
import { Dialog } from '../../../shared/ui/Dialog';
import { Checkbox, Field, Input, Switch } from '../../../shared/ui/form';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { CalendarIcon, CheckIcon, CogIcon, EditIcon, FingerprintIcon, HistoryIcon, MoreIcon, ShieldIcon, SwapIcon, TrashIcon } from '../../../shared/ui/icons';
import { cn } from '../../../shared/lib/cn';
import { formatDateTime, formatNumber } from '../../../shared/lib/format';
import { useActivity, useFleet, useFleetCommand, useForgetMachine, useMachine, useMachinePeople, useMachineRecords, usePresses } from '../api/fingerprint-fleet-api';
import { machineState, stateLight } from '../components/terminal3d/machine-light';
import { ViewerBoundary } from '../components/terminal3d/ViewerBoundary';
import { CopyText, FpStyles, HandPicker, Initial, Menu, Segmented, SyncIcon, panelId, tabId } from '../components/fp-ui';
import { Heartbeat, attentionFor, serverUtc, since, useNow } from '../components/fp-board';
import { FpsButton, IssueList, Led, Lineage, MemoryBar, Readout, SignalStyles, SignalTabs, SyncAction, stopState } from '../components/fp-signal';
import { LinkDialog } from '../components/FleetOverview';
import { CLOCK_WARN_SECONDS, ScheduleDialog, clockText, scheduleText } from '../components/fp-schedule';
import { ActivityList, MoveDialog, branchLabel, errorText, offlineLine, toastFailure } from './FingerprintMachinesPage';
import { deleteFingerBody, deleteFingerConfirm, deleteFingerDone, deleteFingerOutcome, type FingerChoice } from '../lib/fp-delete-finger';
import { useReaderNumeral } from '../../../shared/lib/figure-scope';

const TerminalViewer = lazy(() => import('../components/terminal3d/TerminalViewer'));

type T = ReturnType<typeof useT>;
type Tab = 'people' | 'enrol' | 'records' | 'activity' | 'settings';
type Pending = { kind: 'make_admin' | 'remove_admin' | 'delete_person' | 'rename_person'; person: { id: string; name: string | null } } | null;
type Ask = (body: CreateItFpCommand, done?: string) => Promise<ItFpCommandDto | null>;

const todayLocal = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nameFits = (v: string): boolean => new TextEncoder().encode(v.trim()).length <= 24;
const ID_RE = /^[1-9][0-9]{0,8}$/;

export const FingerprintMachinePage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const key = decodeURIComponent(useParams<{ machineKey: string }>().machineKey ?? '');
  const detail = useMachine(key);
  const fleet = useFleet();
  const command = useFleetCommand();
  const presses = usePresses();
  // A link can open a tab straight away — the gear on the network map opens Settings («easy to access the
  // machine settings, like before»).
  const [params] = useSearchParams();
  const asked = params.get('tab');
  // Enrol and Settings are a manager's tabs: a reader who may not manage opens on the people.
  const managerTab = (asked === 'enrol' || asked === 'settings') && !can(IT_FP_MANAGE);
  const [tab, setTab] = useState<Tab>(!managerTab && (asked === 'enrol' || asked === 'records' || asked === 'activity' || asked === 'settings') ? asked : 'people');
  const [enrolFor, setEnrolFor] = useState<{ id: string; name: string | null } | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [delFinger, setDelFinger] = useState<{ id: string; name: string | null } | null>(null);
  const [moveFrom, setMoveFrom] = useState<ItFpPersonHitDto | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [copyIn, setCopyIn] = useState(false);
  const [scheduling, setScheduling] = useState<ItFpServerDto | null>(null);
  const [linking, setLinking] = useState<ItFpServerDto | null>(null);
  const now = useNow(5000);
  const fmt = (n: number) => formatNumber(n, locale);

  const m = detail.data?.machine;
  const server = detail.data?.server;

  const ask: Ask = async (body, done) => {
    try {
      const c = await presses.press(`${body.kind}:${body.machineKey}`, () => command.mutateAsync(body));
      toast.success(done ?? t('it.fp.toast.queued'), t('it.fp.toast.queuedHint', { machine: m?.name ?? '' }));
      return c;
    } catch (e) {
      toastFailure(e, t, locale);
      return null;
    }
  };

  // Still loading, or it failed: the same console, with the way back to the network on top.
  if (detail.isError || !m || !server) {
    return (
      <PageContainer>
        <SignalStyles />
        <div className="fps">
          <div className="fps-console">
            <div>
              <Lineage label={t('it.fp.sig.trail')} steps={[{ label: 'ECMS', to: '/it/fingerprint-machines' }, { label: t('it.fp.title') }]} />
              {detail.isError ? (
                <div className="p-6">
                  <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
                </div>
              ) : (
                <div className="space-y-5 p-6" aria-hidden>
                  <span className="fps-skel block h-10 w-72" />
                  <div className="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
                    <span className="fps-skel block h-72" />
                    <span className="fps-skel block h-72" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </PageContainer>
    );
  }

  const state = machineState(m);
  const reachable = state.online;
  const canManage = can(IT_FP_MANAGE);
  const canMove = can(IT_FP_TRANSFER) && detail.data?.transfersAvailable === true;
  const why = offlineLine(m, t, locale);
  const busy = (kind: string) => presses.pressing(`${kind}:${m.key}`);
  const branchName = branchLabel(m.branch, m.serverName, locale);
  const clockOff = m.clock !== null && Math.abs(m.clock.driftSeconds) >= CLOCK_WARN_SECONDS;
  const setClock = () => void ask({ kind: 'set_time', machineKey: m.key });
  const issues = attentionFor([m], [server], () => why, t, locale);

  // One console in the «Signal» language, like the network map it is opened from: the line from ECMS
  // to this machine, its name, state and main actions; the machine in 3D beside its readouts (each
  // with the button that acts on it); then the work on it in tabs — all panels sharing their edges.
  const light = stateLight(m);
  const s = stopState(light);
  const status = reachable ? t(m.busy > 0 ? 'it.fp.state.busy' : 'it.fp.state.online') : (why ?? t('it.fp.state.offline'));
  const notYet = <span className="fps-faint">{t('it.fp.m.vitals.notYet')}</span>;
  const facts: [string, ReactNode][] = [
    [t('it.fp.fact.model'), [m.model, m.firmware].filter(Boolean).join(' · ') || notYet],
    [t('it.fp.fact.serial'), m.serial ? <span className="fps-mono" dir="ltr">{m.serial}</span> : notYet],
    [t('it.fp.fact.algorithm'), m.fpVersion === null ? notYet : `ZKFinger ${String(m.fpVersion)}.0`],
    [t('it.fp.fact.role'), t(m.role === 'enroll' ? 'it.fp.role.enroll' : 'it.fp.role.attendance')],
    [t('it.fp.fact.ecms'), m.registered ? t('it.fp.fact.registered') : t('it.fp.fact.notRegistered')],
    [t('it.fp.sig.server'), server.version ? `${server.name} · v${server.version}` : server.name],
  ];

  return (
    <PageContainer>
      <FpStyles />
      <SignalStyles />
      <div className="fps">
        <div className="fps-console lg:grid-cols-[20rem_minmax(0,1fr)]">
          <header className="lg:col-span-2">
            <Lineage
              label={t('it.fp.sig.trail')}
              steps={[
                { label: 'ECMS', to: '/it/fingerprint-machines' },
                { label: branchName, to: m.branch.id ? `/it/fingerprint-machines?branch=${encodeURIComponent(m.branch.id)}` : '/it/fingerprint-machines', wire: server.online ? 'live' : 'down' },
                { label: m.name, wire: s },
              ]}
            />
            <div className="fps-rail !pt-4">
              <div className="min-w-0 flex-1 basis-72">
                <h1 className="fps-title">{m.name}</h1>
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
                  <span className={cn('flex items-center gap-2 font-semibold', s === 'down' ? 'fps-bad' : s === 'idle' ? 'fps-dim' : s === 'busy' ? 'fps-wa' : 'fps-ok')}>
                    <Led s={s} ping />
                    {status}
                  </span>
                  <span className="fps-dim">
                    {branchName}
                    {m.branch.name !== null && server.name !== branchName && ` · ${t('it.fp.m.server', { name: server.name })}`}
                  </span>
                  <CopyText text={`${m.ip}:${m.port}`} label={t('it.fp.copyIp')} doneLabel={t('it.fp.copied')} />
                </div>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                {canManage && (
                  <FpsButton icon={<FingerprintIcon className="h-4 w-4" />} disabled={!reachable} onClick={() => setTab('enrol')}>
                    {t('it.fp.m.action.enrol')}
                  </FpsButton>
                )}
                {can(IT_FP_OPERATE) && m.role !== 'enroll' && (
                  <SyncAction m={m} solid pressing={busy('sync')} disabled={!reachable} onSync={() => void ask({ kind: 'sync', machineKey: m.key })} now={now} t={t} locale={locale}>
                    {t('it.fp.syncNow')}
                  </SyncAction>
                )}
                {/* Every item needs a grant beyond reading: a reader only gets no empty menu. */}
                {(can(IT_FP_OPERATE) || canManage) && (
                  <Menu
                    label={t('it.fp.m.more')}
                    className="h-10 w-10 border border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800"
                    items={[
                      ...(can(IT_FP_OPERATE) ? [{ label: t('it.fp.m.setClock'), icon: <HistoryIcon />, disabled: !reachable, onSelect: setClock }] : []),
                      ...(canManage
                        ? [
                            { label: t('it.fp.m.tab.settings'), icon: <CogIcon />, onSelect: () => setTab('settings') },
                            { label: t('it.fp.m.delete.open'), icon: <TrashIcon />, danger: true, separated: true, onSelect: () => setDeleteOpen(true) },
                          ]
                        : []),
                    ]}
                  >
                    <MoreIcon className="h-4 w-4" />
                  </Menu>
                )}
              </div>
            </div>
          </header>

          {/* Only this machine's problems, each with its fix — the same list the network shows. */}
          {issues.length > 0 && (
            <div className="px-5 py-3 lg:col-span-2">
              <IssueList
                items={issues}
                showMachine={false}
                syncBar={false}
                canOperate={can(IT_FP_OPERATE)}
                canManage={canManage}
                pressing={presses.pressing}
                onSync={() => void ask({ kind: 'sync', machineKey: m.key })}
                onClock={setClock}
                onLink={(sv) => setLinking(sv)}
                now={now}
                t={t}
                locale={locale}
              />
            </div>
          )}

          {/* ── The machine itself, and its branch server's pulse under it ── */}
          <section className="fps-stage relative h-72 lg:h-auto lg:min-h-[21rem]" aria-label={t('it.fp.sig.device')}>
            {/* The 3D view is a picture, never the page: a PC with no WebGL (a remote desktop, a VM)
                shows the stage empty and keeps every control below. */}
            <ViewerBoundary>
              <Suspense fallback={<span className="fps-skel absolute inset-10" />}>
                <TerminalViewer screen={{ light }} label={t('it.fp.viewerLabel', { name: m.name })} className="absolute inset-0 cursor-grab outline-none" />
              </Suspense>
            </ViewerBoundary>
            <div className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px]" style={{ background: 'var(--s)', border: '1px solid var(--l)' }}>
              <Heartbeat alive={server.online} className="h-5 w-16" />
              <span className={cn('truncate font-medium', server.online ? 'fps-ok' : 'fps-bad')}>
                {server.online ? t('it.fp.net.reported', { ago: since(server.lastReportAt, now, t, locale) ?? '' }) : t('it.fp.net.silent', { ago: since(server.lastReportAt, now, t, locale) ?? '' })}
              </span>
            </div>
          </section>

          {/* ── What it reports, each readout with the button that acts on it ── */}
          <section className="min-w-0" aria-label={t('it.fp.sig.readouts')}>
            <div className="fps-cells !border-t-0 sm:[--cols:3]">
              <Readout
                label={t('it.fp.clock.label')}
                tone={clockOff ? 'wa' : null}
                note={m.clock ? t('it.fp.m.panel.checked', { at: since(m.clock.at, now, t, locale) ?? '' }) : null}
                action={
                  can(IT_FP_OPERATE) ? <FpsButton small icon={<HistoryIcon className="h-4 w-4" />} label={t('it.fp.m.setClock')} disabled={!reachable} loading={busy('set_time')} onClick={setClock} /> : undefined
                }
              >
                {clockText(m.clock, t, locale)}
              </Readout>
              <Readout label={t('it.fp.fact.lastSync')} tone={m.lastSync?.status === 'failed' ? 'bad' : null} note={m.lastSync?.message ?? null}>
                {m.lastSync ? `${t(`it.fp.sync.${m.lastSync.status}`)} · ${since(serverUtc(m.lastSync.at), now, t, locale) ?? ''}` : t('it.fp.m.vitals.never')}
              </Readout>
              <Readout label={t('it.fp.fact.lastScan')} note={m.lastScanAt ? formatDateTime(m.lastScanAt, locale) : null}>
                {m.lastScanAt ? (since(m.lastScanAt, now, t, locale) ?? '') : t('it.fp.m.vitals.noScans')}
              </Readout>
              <Readout
                label={t('it.fp.sched.open')}
                ltr
                action={
                  canManage ? (
                    <FpsButton small icon={<CalendarIcon className="h-4 w-4" />} label={t('it.fp.sched.edit')} disabled={!server.online || server.schedule == null} onClick={() => setScheduling(server)} />
                  ) : undefined
                }
              >
                {scheduleText(server.schedule, t)}
              </Readout>
              <Readout label={t('it.fp.tab.people')}>
                <span className="fps-mono">{fmt(m.people)}</span>
              </Readout>
              <Readout label={t('it.fp.tab.admins')}>
                <span className="fps-mono">{fmt(m.admins.length)}</span>
              </Readout>
            </div>
            {m.capacity ? (
              <div className="fps-sec grid gap-5 sm:grid-cols-3">
                <MemoryBar label={t('it.fp.cap.users')} used={m.capacity.users} cap={m.capacity.usersCap} locale={locale} />
                <MemoryBar label={t('it.fp.cap.fingers')} used={m.capacity.fingers} cap={m.capacity.fingersCap} locale={locale} />
                <MemoryBar label={t('it.fp.cap.records')} used={m.capacity.records} cap={m.capacity.recordsCap} locale={locale} />
              </div>
            ) : (
              <p className="fps-sec fps-dim text-[13px]">
                {t('it.fp.m.vitals.memory')}: {t('it.fp.m.vitals.memoryHint')}
              </p>
            )}
            <dl className="fps-sec grid gap-x-8 gap-y-3.5 border-t sm:grid-cols-2 xl:grid-cols-3" style={{ borderColor: 'var(--l)' }}>
              {facts.map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="fps-label">{k}</dt>
                  <dd className="mt-1 truncate text-[13px] font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* ── The work on this machine, in tabs ── */}
          <section className="min-w-0 lg:col-span-2">
            <SignalTabs
              idBase="fp-m"
              label={m.name}
              value={tab}
              onChange={setTab}
              items={[
                { id: 'people', label: t('it.fp.tab.people'), count: fmt(m.people) },
                ...(canManage ? [{ id: 'enrol' as const, label: t('it.fp.m.tab.enrol') }] : []),
                { id: 'records', label: t('it.fp.m.tab.records') },
                { id: 'activity', label: t('it.fp.tab.activity') },
                ...(canManage ? [{ id: 'settings' as const, label: t('it.fp.m.tab.settings') }] : []),
              ]}
            />
            <div key={tab} className="p-4 sm:p-6" role="tabpanel" id={panelId('fp-m', tab)} aria-labelledby={tabId('fp-m', tab)}>
              {tab === 'people' && (
                <PeopleTab
                  m={m}
                  t={t}
                  locale={locale}
                  canManage={canManage}
                  canMove={canMove}
                  reachable={reachable}
                  onEnrol={(p) => {
                    setEnrolFor(p);
                    setTab('enrol');
                  }}
                  onAsk={setPending}
                  onDeleteFinger={setDelFinger}
                  onMove={setMoveFrom}
                  {...(canMove ? { onCopyIn: () => setCopyIn(true) } : {})}
                />
              )}
              {tab === 'enrol' && canManage && <EnrolTab m={m} t={t} reachable={reachable} preset={enrolFor} onAsk={ask} />}
              {tab === 'records' && <RecordsTab m={m} serverName={server.name} t={t} locale={locale} />}
              {tab === 'activity' && <MachineActivity machineKey={m.key} t={t} locale={locale} />}
              {tab === 'settings' && canManage && <SettingsTab m={m} t={t} onAsk={ask} busy={busy('update_machine')} />}
            </div>
          </section>
        </div>
      </div>

      <DeleteMachineDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} m={m} t={t} onAsk={ask} />
      <PersonDialog m={m} pending={pending} onClose={() => setPending(null)} t={t} onAsk={ask} busy={command.isPending} />
      {delFinger !== null && <DeleteFingerDialog m={m} person={delFinger} reachable={reachable} onClose={() => setDelFinger(null)} t={t} locale={locale} onAsk={ask} />}
      <MoveDialog open={moveFrom !== null} onClose={() => setMoveFrom(null)} from={moveFrom} machines={fleet.data?.machines ?? []} locale={locale} t={t} />
      {/* «copy a user from another branch … easily»: anyone, from any branch, straight onto this machine. */}
      <MoveDialog open={copyIn} onClose={() => setCopyIn(false)} from={null} to={m} machines={fleet.data?.machines ?? []} locale={locale} t={t} />
      <ScheduleDialog server={scheduling} onClose={() => setScheduling(null)} t={t} />
      <LinkDialog server={linking} onClose={() => setLinking(null)} t={t} locale={locale} />
    </PageContainer>
  );
};

/**
 * «delete a machine from this dashboard … I will test and maybe it will not work». Through its
 * branch server when that server is online (the machine leaves its Settings there too); when the
 * server is offline, ECMS can only forget it — it comes back if that server reports it again.
 * Scans already taken are kept, and nothing on the machine itself is touched.
 */
const DeleteMachineDialog = ({ open, onClose, m, t, onAsk }: { open: boolean; onClose: () => void; m: ItFpMachineDto; t: T; onAsk: Ask }): JSX.Element => {
  const navigate = useNavigate();
  const forget = useForgetMachine();
  const [busy, setBusy] = useState(false);
  const viaServer = m.serverOnline;
  const go = async () => {
    setBusy(true);
    try {
      if (viaServer) {
        const c = await onAsk({ kind: 'remove_machine', machineKey: m.key }, t('it.fp.m.delete.sent'));
        if (!c) return;
      } else {
        await forget.mutateAsync(m.key);
        toast.success(t('it.fp.m.delete.forgotten'), m.name);
      }
      onClose();
      navigate('/it/fingerprint-machines');
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('it.fp.m.delete.title', { name: m.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('it.fp.cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void go()}>
            {t('it.fp.m.delete.confirm')}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
        <p>{viaServer ? t('it.fp.m.delete.bodyOnline', { server: m.serverName }) : t('it.fp.m.delete.bodyOffline', { server: m.serverName })}</p>
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">{t('it.fp.m.delete.kept')}</p>
      </div>
    </Dialog>
  );
};


// ── People ──────────────────────────────────────────────────────────────────────────────────────

const PeopleTab = ({
  m,
  t,
  locale,
  canManage,
  canMove,
  reachable,
  onEnrol,
  onAsk,
  onDeleteFinger,
  onMove,
  onCopyIn,
}: {
  m: ItFpMachineDto;
  t: T;
  locale: Locale;
  canManage: boolean;
  canMove: boolean;
  reachable: boolean;
  onEnrol: (p: { id: string; name: string | null }) => void;
  onAsk: (p: Pending) => void;
  /** «حذف بصمة»: a fingerprint off the machine, the person kept — an admin's too. */
  onDeleteFinger: (p: { id: string; name: string | null }) => void;
  onMove: (p: ItFpPersonHitDto) => void;
  /** Copy someone from another branch onto this machine (when moving between branches is possible). */
  onCopyIn?: () => void;
}): JSX.Element => {
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(50);
  const people = useMachinePeople(m.key, search);
  const all = people.data ?? [];
  const rows = all.slice(0, limit);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-80">
          <SearchInput value={search} onChange={setSearch} placeholder={t('it.fp.people.search')} />
        </div>
        {onCopyIn ? (
          <Button size="sm" variant="secondary" disabled={!reachable} leftIcon={<SwapIcon className="h-4 w-4" />} onClick={onCopyIn}>
            {t('it.fp.move.intoOpen')}
          </Button>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('it.fp.admins.hint')}</p>
        )}
      </div>
      <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 [scrollbar-width:thin] dark:border-slate-800">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            <tr>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.m.col.person')}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.m.col.id')}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.fact.role')}</th>
              <th className="px-4 py-2.5 text-end font-medium">{t('it.fp.m.col.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((p) => {
              const who = p.name ?? p.id;
              return (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-3">
                      <Initial name={p.name} admin={p.admin} />
                      <span className="truncate font-medium text-slate-800 dark:text-slate-100">{p.name ?? t('it.fp.noName')}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2 font-figures text-slate-600 dark:text-slate-300" dir="ltr">
                    {p.id}
                  </td>
                  <td className="px-4 py-2">{p.admin ? <Badge tone="brand" size="sm">{t('it.fp.admin')}</Badge> : <span className="text-slate-500">{t('it.fp.m.user')}</span>}</td>
                  <td className="px-4 py-2">
                    <div className="flex items-center justify-end gap-1">
                      {canManage && (
                        <Button size="sm" variant="ghost-brand" disabled={!reachable} onClick={() => onEnrol(p)} aria-label={`${t('it.fp.m.action.enrol')}: ${who}`}>
                          <FingerprintIcon className="h-4 w-4" />
                          <span className="hidden sm:inline">{t('it.fp.m.action.enrolShort')}</span>
                        </Button>
                      )}
                      {(canManage || canMove) && (
                        <Menu
                          label={`${t('it.fp.m.col.actions')}: ${who}`}
                          className="h-8 w-8"
                          items={[
                            ...(canManage
                              ? [
                                  { label: t('it.fp.m.action.rename'), icon: <EditIcon />, disabled: !reachable, onSelect: () => onAsk({ kind: 'rename_person', person: p }) },
                                  {
                                    label: t(p.admin ? 'it.fp.action.removeAdmin' : 'it.fp.action.makeAdmin'),
                                    icon: <ShieldIcon />,
                                    disabled: !reachable,
                                    onSelect: () => onAsk({ kind: p.admin ? 'remove_admin' : 'make_admin', person: p }),
                                  },
                                ]
                              : []),
                            ...(canMove ? [{ label: t('it.fp.action.move'), icon: <SwapIcon />, onSelect: () => onMove(p) }] : []),
                            ...(canManage
                              ? [{ label: t('it.fp.action.deleteFinger'), icon: <FingerprintIcon />, danger: true, separated: true, disabled: !reachable, onSelect: () => onDeleteFinger(p) }]
                              : []),
                            ...(canManage && !p.admin
                              ? [{ label: t('it.fp.action.delete'), icon: <TrashIcon />, danger: true, disabled: !reachable, onSelect: () => onAsk({ kind: 'delete_person', person: p }) }]
                              : []),
                          ]}
                        >
                          <MoreIcon className="h-4 w-4" />
                        </Menu>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {people.isLoading && <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>}
        {people.data?.length === 0 && <p className="py-8 text-center text-sm text-slate-500">{t('it.fp.people.none')}</p>}
      </div>
      {all.length > rows.length && (
        <div className="mt-3 flex items-center justify-between gap-3 text-sm text-slate-500 dark:text-slate-400">
          <span>{t('it.fp.m.showing', { shown: formatNumber(rows.length, locale), total: formatNumber(all.length, locale) })}</span>
          <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 100)}>
            {t('it.fp.m.showMore')}
          </Button>
        </div>
      )}
    </div>
  );
};

/** Confirm a person action, or rename the person. */
const PersonDialog = ({ m, pending, onClose, t, onAsk, busy }: { m: ItFpMachineDto; pending: Pending; onClose: () => void; t: T; onAsk: Ask; busy: boolean }): JSX.Element => {
  const [name, setName] = useState('');
  useEffect(() => {
    if (pending?.kind === 'rename_person') setName(pending.person.name ?? '');
  }, [pending]);
  const rename = pending?.kind === 'rename_person';
  const bad = rename && (!name.trim() || !nameFits(name));
  const go = async () => {
    if (pending === null) return;
    const body: CreateItFpCommand =
      pending.kind === 'rename_person'
        ? { kind: 'rename_person', machineKey: m.key, userId: pending.person.id, params: { name: name.trim() } }
        : { kind: pending.kind, machineKey: m.key, userId: pending.person.id };
    if (await onAsk(body)) onClose();
  };
  return (
    <Dialog
      open={pending !== null}
      onClose={onClose}
      title={pending ? (rename ? t('it.fp.m.rename.title', { id: pending.person.id }) : t(`it.fp.confirm.${pending.kind}.title`)) : ''}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('it.fp.cancel')}
          </Button>
          <Button variant={pending?.kind === 'delete_person' || pending?.kind === 'remove_admin' ? 'danger' : 'primary'} loading={busy} disabled={bad} onClick={() => void go()}>
            {pending ? (rename ? t('it.fp.m.save') : t(`it.fp.confirm.${pending.kind}.button`)) : ''}
          </Button>
        </>
      }
    >
      {pending && rename ? (
        <Field label={t('it.fp.m.rename.name')} htmlFor="fp-rename" hint={t('it.fp.m.nameHint')} error={name && !nameFits(name) ? t('it.fp.m.nameTooLong') : undefined}>
          <Input id="fp-rename" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
      ) : pending ? (
        <p className="text-sm text-slate-700 dark:text-slate-200">
          {t(`it.fp.confirm.${pending.kind}.body`, { name: pending.person.name ?? t('it.fp.idOf', { id: pending.person.id }), id: pending.person.id, machine: m.name })}
        </p>
      ) : null}
    </Dialog>
  );
};

/**
 * «حذف بصمة»: one finger (the same picker as «تسجيل بصمة») or all of them, confirmed in words, then
 * followed until the branch server answers — «Deleted N, M left», or its own message as it says it
 * (an older branch server: «doesn't know how to delete_finger. Update it»).
 */
export const DeleteFingerDialog = ({
  m,
  person,
  reachable,
  onClose,
  t,
  locale,
  onAsk,
  initialChoice = null,
}: {
  m: ItFpMachineDto;
  person: { id: string; name: string | null };
  reachable: boolean;
  onClose: () => void;
  t: T;
  locale: Locale;
  onAsk: Ask;
  /** A finger (or all) already chosen when it opens; none by default. */
  initialChoice?: FingerChoice | null;
}): JSX.Element => {
  const [choice, setChoice] = useState<FingerChoice | null>(initialChoice);
  const [sent, setSent] = useState<ItFpCommandDto | null>(null);
  const [busy, setBusy] = useState(false);
  const activity = useActivity(m.key);
  // The command as the activity last read it (every 2 s while it is open), else as it was sent.
  const c = sent === null ? null : (activity.data?.commands.find((x) => x.id === sent.id) ?? sent);
  const open = c !== null && ['waiting', 'sent', 'queued', 'running'].includes(c.status);
  const who = person.name ?? t('it.fp.idOf', { id: person.id });
  const go = async () => {
    if (choice === null) return;
    setBusy(true);
    try {
      const made = await onAsk(deleteFingerBody(m.key, person.id, choice));
      if (made) setSent(made);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('it.fp.m.delFinger.title', { name: who })}
      footer={
        c === null ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('it.fp.cancel')}
            </Button>
            <Button variant="danger" loading={busy} disabled={choice === null || !reachable} onClick={() => void go()}>
              {t('it.fp.m.delFinger.button')}
            </Button>
          </>
        ) : (
          <>
            {!open && (
              <Button
                variant="secondary"
                onClick={() => {
                  setSent(null);
                  setChoice(null);
                }}
              >
                {t('it.fp.m.delFinger.another')}
              </Button>
            )}
            <Button variant={open ? 'secondary' : 'primary'} onClick={onClose}>
              {t('it.fp.close')}
            </Button>
          </>
        )
      }
    >
      {c === null ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('it.fp.m.delFinger.pick')}</p>
          {/* Both hands side by side, smaller than on the Register tab, so the sentence that says what
              goes stays in sight above the Delete button. */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-5 dark:border-slate-800 dark:bg-slate-800/40 [&_figure]:max-w-[140px] sm:[&_figure]:max-w-[170px]">
            <HandPicker selected={typeof choice === 'number' ? choice : null} onSelect={setChoice} t={t} />
            <div className="mt-4 flex justify-center">
              <Button size="sm" variant={choice === 'all' ? 'danger' : 'secondary'} aria-pressed={choice === 'all'} onClick={() => setChoice('all')}>
                {t('it.fp.m.delFinger.all')}
              </Button>
            </div>
          </div>
          <p
            role="status"
            className={cn(
              'rounded-lg px-3 py-2 text-sm',
              choice === null ? 'text-amber-700 dark:text-amber-300' : 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200',
            )}
          >
            {choice === null ? t('it.fp.m.delFinger.pickFirst') : deleteFingerConfirm(choice, person, m.name, t)}
          </p>
          {/* «i could not press on these button»: Delete greyed out says why, beside it. */}
          {!reachable && <p className="text-sm font-medium text-amber-700 dark:text-amber-300">{t('it.fp.m.enrol.why.offline')}</p>}
        </div>
      ) : (
        <DeleteFingerProgress c={c} who={who} t={t} locale={locale} />
      )}
    </Dialog>
  );
};

/** Where one «حذف بصمة» is, once sent: waiting, deleting, «Deleted N, M left», or the branch server's refusal. */
export const DeleteFingerProgress = ({ c, who, t, locale }: { c: ItFpCommandDto; who: string; t: T; locale: Locale }): JSX.Element => {
  const open = ['waiting', 'sent', 'queued', 'running'].includes(c.status);
  const outcome = deleteFingerOutcome(c);
  return (
    <div className="py-4 text-center" aria-live="polite" data-outcome={open ? 'open' : c.status}>
      <div
        className={cn(
          'mx-auto grid h-16 w-16 place-items-center rounded-full',
          c.status === 'succeeded'
            ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300'
            : open
              ? 'bg-brand-100 text-brand-600 dark:bg-brand-950 dark:text-brand-300'
              : 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300',
        )}
      >
        {c.status === 'succeeded' ? <CheckIcon className="h-8 w-8" /> : <FingerprintIcon className={cn('h-8 w-8', open && 'animate-pulse motion-reduce:animate-none')} />}
      </div>
      <p className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">{who}</p>
      {open ? (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t(c.status === 'running' ? 'it.fp.m.delFinger.working' : 'it.fp.m.delFinger.waiting')}</p>
      ) : c.status === 'succeeded' ? (
        <p className="mt-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">{outcome === null ? t('it.fp.status.succeeded') : deleteFingerDone(outcome, t, locale)}</p>
      ) : (
        <div className="mt-1 space-y-1">
          {/* Refused is the branch server's answer; a command it never finished (timed out,
              cancelled) says only that, as some fingerprints may already be gone. */}
          <p className="text-sm font-medium text-red-700 dark:text-red-300">{t(c.status === 'failed' ? 'it.fp.m.delFinger.refused' : 'it.fp.m.delFinger.unfinished')}</p>
          {/* The branch server's own words, as it says them. */}
          <p dir="auto" className="break-words text-sm text-slate-700 [overflow-wrap:anywhere] dark:text-slate-200">
            {c.message ?? t(`it.fp.status.${c.status}`)}
          </p>
        </div>
      )}
    </div>
  );
};

// ── Add a person and register a fingerprint ─────────────────────────────────────────────────────

const EnrolTab = ({ m, t, reachable, preset, onAsk }: { m: ItFpMachineDto; t: T; reachable: boolean; preset: { id: string; name: string | null } | null; onAsk: Ask }): JSX.Element => {
  const [mode, setMode] = useState<'new' | 'existing'>(preset ? 'existing' : 'new');
  const [picked, setPicked] = useState<{ id: string; name: string | null } | null>(preset);
  const [search, setSearch] = useState('');
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [admin, setAdmin] = useState(false);
  const [finger, setFinger] = useState<number | null>(6);
  const [watch, setWatch] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number[]>([]);
  const people = useMachinePeople(m.key, search);
  const all = useMachinePeople(m.key, '');
  const activity = useActivity(m.key);
  const known = useMemo(() => new Set((all.data ?? []).map((p) => p.id)), [all.data]);

  const idTaken = mode === 'new' && ID_RE.test(id) && known.has(id);
  const newOk = ID_RE.test(id) && name.trim().length > 0 && nameFits(name) && !idTaken;
  const who = mode === 'existing' ? picked : newOk ? { id, name: name.trim() } : null;
  const watched = activity.data?.commands.find((c) => c.id === watch) ?? null;
  // «i could not press on these button»: a greyed-out button must say why, right beside it.
  const takenBy = idTaken ? ((all.data ?? []).find((p) => p.id === id) ?? null) : null;
  const blocker: string | null = !reachable
    ? t('it.fp.m.enrol.why.offline')
    : mode === 'existing'
      ? picked
        ? null
        : t('it.fp.m.enrol.why.pick')
      : !id
        ? t('it.fp.m.enrol.why.id')
        : !ID_RE.test(id)
          ? t('it.fp.m.enrol.why.idBad')
          : idTaken
            ? t('it.fp.m.enrol.why.idTaken', { id, name: takenBy?.name ?? t('it.fp.noName') })
            : !name.trim()
              ? t('it.fp.m.enrol.why.name')
              : !nameFits(name)
                ? t('it.fp.m.enrol.why.nameLong')
                : null;
  const startBlocker = blocker ?? (finger === null ? t('it.fp.m.enrol.why.finger') : null);

  useEffect(() => {
    if (watched?.kind === 'enroll_finger' && watched.status === 'succeeded' && finger !== null) setDone((d) => (d.includes(finger) ? d : [...d, finger]));
  }, [watched?.status, watched?.kind, finger]);

  const start = async (withFinger: boolean) => {
    if (!who) return;
    setBusy(true);
    try {
      if (mode === 'new') {
        const added = await onAsk({ kind: 'add_person', machineKey: m.key, userId: who.id, params: { name: who.name ?? '', admin } }, t('it.fp.m.enrol.added'));
        if (!added) return;
        if (!withFinger || finger === null) {
          setWatch(added.id);
          return;
        }
        setMode('existing');
        setPicked(who);
      }
      if (finger === null) return;
      const c = await onAsk({ kind: 'enroll_finger', machineKey: m.key, userId: who.id, params: { finger } }, t('it.fp.m.enrol.started'));
      if (c) setWatch(c.id);
    } finally {
      setBusy(false);
    }
  };

  if (watched) {
    return (
      <EnrolProgress
        c={watched}
        t={t}
        onAnotherFinger={() => setWatch(null)}
        onNewPerson={() => {
          setWatch(null);
          setPicked(null);
          setMode('new');
          setId('');
          setName('');
          setAdmin(false);
          setDone([]);
        }}
      />
    );
  }

  return (
    <div className="space-y-8">
      <section>
        <StepTitle n={1} title={t('it.fp.m.enrol.person')} />
        <div className="mt-3">
          <Segmented
            label={t('it.fp.m.enrol.person')}
            value={mode}
            onChange={setMode}
            items={(['new', 'existing'] as const).map((x) => ({ id: x, label: t(`it.fp.m.enrol.${x}`) }))}
          />
        </div>
        {mode === 'new' ? (
          <div className="mt-4 grid max-w-2xl gap-4 sm:grid-cols-2">
            <Field label={t('it.fp.m.enrol.id')} htmlFor="fp-en-id" hint={t('it.fp.m.enrol.idHint')} error={idTaken ? t('it.fp.m.enrol.idTaken') : undefined}>
              <Input id="fp-en-id" dir="ltr" inputMode="numeric" value={id} onChange={(e) => setId(e.target.value.replace(/\D/g, '').slice(0, 9))} />
            </Field>
            <Field label={t('it.fp.m.enrol.name')} htmlFor="fp-en-name" hint={t('it.fp.m.nameHint')} error={name && !nameFits(name) ? t('it.fp.m.nameTooLong') : undefined}>
              <Input id="fp-en-name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Checkbox className="sm:col-span-2" label={t('it.fp.m.enrol.admin')} checked={admin} onChange={(e) => setAdmin(e.target.checked)} />
          </div>
        ) : picked ? (
          <div className="mt-4 flex max-w-md items-center gap-3 rounded-lg border border-brand-200 bg-brand-50 p-3 dark:border-brand-800 dark:bg-brand-950/40">
            <Initial name={picked.name} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">{picked.name ?? t('it.fp.noName')}</div>
              <div className="font-figures text-xs text-slate-500" dir="ltr">
                ID {picked.id}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>
              {t('it.fp.move.change')}
            </Button>
          </div>
        ) : (
          <div className="mt-4 max-w-md">
            <SearchInput value={search} onChange={setSearch} placeholder={t('it.fp.m.enrol.pick')} />
            <ul className="mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {(people.data ?? []).slice(0, 100).map((p) => (
                <li key={p.id}>
                  <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => setPicked(p)}>
                    <Initial name={p.name} admin={p.admin} />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-800 dark:text-slate-100">{p.name ?? t('it.fp.noName')}</span>
                    <span className="font-figures text-xs text-slate-500" dir="ltr">
                      {p.id}
                    </span>
                  </button>
                </li>
              ))}
              {people.data?.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">{t('it.fp.people.none')}</li>}
            </ul>
          </div>
        )}
      </section>

      <section>
        <StepTitle n={2} title={t('it.fp.m.enrol.finger')} />
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{finger === null ? t('it.fp.m.enrol.pickFinger') : t('it.fp.m.enrol.chosen', { finger: `${t(finger < 5 ? 'it.fp.m.enrol.left' : 'it.fp.m.enrol.right')} · ${t(`it.fp.finger.${finger}`)}` })}</p>
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 dark:border-slate-800 dark:bg-slate-800/40">
          <HandPicker selected={finger} onSelect={setFinger} done={done} t={t} />
        </div>
      </section>

      <section className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button disabled={!who || startBlocker !== null} loading={busy} onClick={() => void start(true)}>
          {!busy && <FingerprintIcon className="h-4 w-4" />}
          {t('it.fp.m.enrol.start')}
        </Button>
        {mode === 'new' && (
          <Button variant="secondary" disabled={!who || blocker !== null || busy} onClick={() => void start(false)}>
            {t('it.fp.m.enrol.addOnly')}
          </Button>
        )}
        {startBlocker ? (
          <div role="status" className="flex flex-col items-start gap-1.5 sm:ms-2">
            <p className="text-sm font-medium text-amber-700 dark:text-amber-300">{startBlocker}</p>
            {takenBy && (
              <Button
                size="sm"
                variant="ghost-brand"
                onClick={() => {
                  setPicked(takenBy);
                  setMode('existing');
                }}
              >
                {t('it.fp.m.enrol.why.useExisting', { name: takenBy.name ?? takenBy.id })}
              </Button>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:ms-2">{t('it.fp.m.enrol.how', { machine: m.name })}</p>
        )}
      </section>
    </div>
  );
};

const StepTitle = ({ n, title }: { n: number; title: string }): JSX.Element => {
  const numeral = useReaderNumeral();
  return (
    <h3 className="flex items-center gap-2.5 text-base font-semibold text-slate-900 dark:text-slate-100">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300">{numeral(n)}</span>
      {title}
    </h3>
  );
};

const EnrolProgress = ({ c, t, onAnotherFinger, onNewPerson }: { c: ItFpCommandDto; t: T; onAnotherFinger: () => void; onNewPerson: () => void }): JSX.Element => {
  const presses = Number((c.result as { presses?: number } | null)?.presses ?? 0);
  const ok = c.status === 'succeeded';
  const failed = c.status === 'failed' || c.status === 'cancelled' || c.status === 'expired';
  const enrol = c.kind === 'enroll_finger';
  const line = ok
    ? t(enrol ? 'it.fp.m.enrol.progress.done' : 'it.fp.m.enrol.progress.added')
    : failed
      ? t('it.fp.m.enrol.progress.failed', { message: c.message ?? t(`it.fp.status.${c.status}`) })
      : c.status === 'waiting' || c.status === 'sent'
        ? t('it.fp.m.enrol.progress.waiting')
        : enrol
          ? t('it.fp.m.enrol.progress.press', {
              n: Math.min(presses + 1, IT_FP_ENROLL_PRESSES),
              total: IT_FP_ENROLL_PRESSES,
            })
          : t('it.fp.m.enrol.progress.working');
  return (
    <div className="mx-auto max-w-md py-8 text-center" aria-live="polite">
      <div
        className={cn(
          'mx-auto grid h-24 w-24 place-items-center rounded-full',
          ok ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300' : failed ? 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300' : 'bg-brand-100 text-brand-600 dark:bg-brand-950 dark:text-brand-300',
        )}
      >
        {ok ? <CheckIcon className="h-10 w-10" /> : <FingerprintIcon className={cn('h-10 w-10', !failed && 'animate-pulse motion-reduce:animate-none')} />}
      </div>
      <p className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">{c.personName ?? t('it.fp.idOf', { id: c.userId ?? '' })}</p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{line}</p>
      {enrol && (
        <div className="mt-5 flex justify-center gap-2" aria-hidden>
          {Array.from({ length: IT_FP_ENROLL_PRESSES }, (_, i) => (
            <span key={i} className={cn('h-2 w-12 rounded-full transition-colors', i < presses || ok ? (ok ? 'bg-emerald-500' : 'bg-brand-500') : 'bg-slate-200 dark:bg-slate-700')} />
          ))}
        </div>
      )}
      {(ok || failed) && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button variant="secondary" onClick={onAnotherFinger}>
            {t('it.fp.m.enrol.anotherFinger')}
          </Button>
          <Button variant="ghost" onClick={onNewPerson}>
            {t('it.fp.m.enrol.another')}
          </Button>
        </div>
      )}
    </div>
  );
};

// ── Records: this machine's scans of one day ────────────────────────────────────────────────────

const VERIFY: Record<number, string> = { 0: 'password', 1: 'finger', 2: 'card', 3: 'password', 4: 'card', 15: 'face' };

const RecordsTab = ({ m, serverName, t, locale }: { m: ItFpMachineDto; serverName: string; t: T; locale: Locale }): JSX.Element => {
  const [date, setDate] = useState(todayLocal());
  const [search, setSearch] = useState('');
  const records = useMachineRecords(m.key, date, true);
  const data = records.data;
  const all = data?.records ?? [];
  const q = search.trim().toLowerCase();
  const list = all.filter((r) => q === '' || r.userId.startsWith(q) || (r.name ?? '').toLowerCase().includes(q));
  const sorted = [...all].sort((a, b) => a.at.localeCompare(b.at));
  const time = (at: string) => at.slice(11, 19) || at;
  const figures = [
    { label: t('it.fp.m.records.scans'), value: data ? formatNumber(all.length, locale) : undefined },
    { label: t('it.fp.m.records.people'), value: data ? formatNumber(new Set(all.map((r) => r.userId)).size, locale) : undefined },
    { label: t('it.fp.m.records.first'), value: data ? (sorted[0] ? time(sorted[0].at) : '—') : undefined },
    { label: t('it.fp.m.records.last'), value: data ? (sorted.length ? time(sorted[sorted.length - 1]?.at ?? '') : '—') : undefined },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('it.fp.m.records.date')} htmlFor="fp-rec-date" className="w-44">
          <Input id="fp-rec-date" type="date" dir="ltr" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <div className="w-full sm:w-64">
          <SearchInput value={search} onChange={setSearch} placeholder={t('it.fp.people.search')} />
        </div>
        <Button variant="secondary" loading={records.isFetching && !data} onClick={() => void records.refetch()}>
          <SyncIcon className="h-4 w-4" />
          {t('it.fp.m.records.refresh')}
        </Button>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {figures.map((f) => (
          <div key={f.label} className="rounded-lg border border-slate-200 px-4 py-3 dark:border-slate-800">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{f.label}</dt>
            <dd className="mt-1">{f.value === undefined ? <Skeleton className="h-6 w-12" /> : <span className="font-figures text-xl font-semibold text-slate-900 dark:text-slate-100">{f.value}</span>}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        {data?.pending && (
          <span className={cn('inline-flex items-center gap-2', m.serverOnline ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400')}>
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-e-transparent motion-reduce:animate-none" aria-hidden />
            {m.serverOnline ? t('it.fp.m.records.pending', { server: serverName }) : t('it.fp.m.records.offline')}
          </span>
        )}
        {data?.receivedAt && <span>{t('it.fp.m.records.asOf', { at: formatDateTime(data.receivedAt, locale) })}</span>}
        {data?.truncated && <span>· {t('it.fp.m.records.truncated')}</span>}
      </div>

      <div className="mt-3 max-h-[640px] overflow-auto rounded-lg border border-slate-200 [scrollbar-width:thin] dark:border-slate-800">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="sticky top-0 z-[1] bg-slate-50 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            <tr>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.m.records.time')}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.m.col.person')}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.m.col.id')}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.m.records.method')}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t('it.fp.m.records.state')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.slice(0, 1000).map((r, i) => (
              <tr key={`${r.userId}-${r.at}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td className="px-4 py-2 font-figures text-slate-800 dark:text-slate-100" dir="ltr">
                  {time(r.at)}
                </td>
                <td className="px-4 py-2 text-slate-800 dark:text-slate-100">{r.name ?? t('it.fp.noName')}</td>
                <td className="px-4 py-2 font-figures text-slate-600 dark:text-slate-300" dir="ltr">
                  {r.userId}
                </td>
                <td className="px-4 py-2 text-slate-600 dark:text-slate-300">{t(`it.fp.verify.${r.verify !== null && VERIFY[r.verify] ? VERIFY[r.verify] : 'other'}`)}</td>
                <td className="px-4 py-2 text-slate-600 dark:text-slate-300">{t(`it.fp.punch.${r.punch >= 0 && r.punch <= 5 ? r.punch : 'other'}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data && records.isLoading && <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>}
        {data && list.length === 0 && !data.pending && <p className="py-10 text-center text-sm text-slate-500">{t('it.fp.m.records.none')}</p>}
      </div>
    </div>
  );
};

// ── Activity and settings ───────────────────────────────────────────────────────────────────────

const MachineActivity = ({ machineKey, t, locale }: { machineKey: string; t: T; locale: Locale }): JSX.Element => {
  const activity = useActivity(machineKey);
  return (
    <div className="-m-4 sm:-m-6">
      <ActivityList commands={activity.data?.commands ?? []} transfers={activity.data?.transfers ?? []} locale={locale} t={t} />
    </div>
  );
};

const SettingsTab = ({ m, t, onAsk, busy }: { m: ItFpMachineDto; t: T; onAsk: Ask; busy: boolean }): JSX.Element => {
  const [name, setName] = useState(m.name);
  const [ip, setIp] = useState(m.ip);
  const [port, setPort] = useState(String(m.port));
  const [enabled, setEnabled] = useState(m.enabled);
  const ipOk = /^(\d{1,3})(\.\d{1,3}){3}$/.test(ip.trim()) && ip.trim().split('.').every((n) => Number(n) <= 255);
  const portN = Number(port);
  const changed = name.trim() !== m.name || ip.trim() !== m.ip || portN !== m.port || enabled !== m.enabled;
  const valid = name.trim().length > 0 && name.trim().length <= 60 && ipOk && Number.isInteger(portN) && portN >= 1 && portN <= 65535;
  const save = async () => {
    const params: NonNullable<CreateItFpCommand['params']> = {
      ...(name.trim() !== m.name ? { machineName: name.trim() } : {}),
      ...(ip.trim() !== m.ip ? { ip: ip.trim() } : {}),
      ...(portN !== m.port ? { port: portN } : {}),
      ...(enabled !== m.enabled ? { enabled } : {}),
    };
    await onAsk({ kind: 'update_machine', machineKey: m.key, params }, t('it.fp.m.settings.sent'));
  };
  return (
    <div className="max-w-2xl space-y-5">
      <Field label={t('it.fp.addMachine.name')} htmlFor="fp-set-name">
        <Input id="fp-set-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
        <Field label={t('it.fp.addMachine.ip')} htmlFor="fp-set-ip" error={ip && !ipOk ? t('it.fp.addMachine.ipBad') : undefined}>
          <Input id="fp-set-ip" dir="ltr" value={ip} onChange={(e) => setIp(e.target.value)} />
        </Field>
        <Field label={t('it.fp.addMachine.port')} htmlFor="fp-set-port">
          <Input id="fp-set-port" dir="ltr" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} />
        </Field>
      </div>
      <Switch label={t('it.fp.m.settings.enabled')} checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
      {!enabled && m.enabled && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">{t('it.fp.m.settings.offWarn')}</p>}
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">{t('it.fp.m.settings.hint')}</p>
      <Button disabled={!changed || !valid} loading={busy} onClick={() => void save()}>
        {t('it.fp.m.settings.save')}
      </Button>
    </div>
  );
};
