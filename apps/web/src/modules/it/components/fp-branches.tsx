// The branches, under the data-flow drawing (owner, 2026-12-01: «only the branches, then the machines'
// icons, and when I press one it opens the panel for me»). One row per branch — its name, whether it
// reports, and the few things done per branch — then its machines as icons. A machine opens in a side
// panel with what is known about it and what can be done; its full page is one click further.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type ItFpMachineDto, type ItFpServerDto, type Locale } from '@ecms/contracts';
import { cn } from '../../../shared/lib/cn';
import { formatNumber } from '../../../shared/lib/format';
import { SideLayer } from '../../../shared/ui/SideLayer';
import { CalendarIcon, CogIcon, EditIcon, LinkIcon, PlusIcon } from '../../../shared/ui/icons';
import { Input } from '../../../shared/ui/form';
import { machineState, type MachineLight } from './terminal3d/machine-light';
import { fpMachinePath, serverUtc, since, usePrefersReducedMotion } from './fp-board';
import { clockText, scheduleText } from './fp-schedule';
import {
  FpsButton,
  LINK_BUTTON,
  Led,
  MemoryBar,
  SyncBar,
  SyncButton,
  laneId,
  stopState,
  type Lane,
} from './fp-signal';
import { type useT } from '../../../platform/localization/useT';

type T = ReturnType<typeof useT>;

const CSS = `
.fpr-row{padding:1rem 1.25rem 1.15rem;scroll-margin-top:1rem}
.fpr-row+.fpr-row{border-top:1px solid var(--l)}
.fpr-head{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem 1rem}
.fpr-icons{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:.85rem}
.fpr-m{position:relative;display:flex;flex-direction:column;align-items:center;gap:.4rem;width:6.5rem;padding:.6rem .35rem .5rem;border-radius:.75rem;border:1px solid var(--l);background:var(--s);text-align:center;transition:border-color .15s,box-shadow .15s,transform .15s}
.fpr-m:hover{border-color:rgb(var(--brand-400));box-shadow:0 4px 14px -6px rgba(15,23,42,.25);transform:translateY(-1px)}
.fpr-m[data-state=down]{border-color:color-mix(in srgb,var(--bad) 45%,var(--l))}
.fpr-m[data-found=true]{box-shadow:0 0 0 2px var(--s),0 0 0 4px rgb(var(--brand-500))}
.fpr-pic{position:relative;display:grid;place-items:center;width:3.4rem;height:4rem;border-radius:.6rem;background:var(--s2)}
.fpr-pic img{width:100%;height:100%;object-fit:contain;padding:3px}
.fpr-pic .fps-led{position:absolute;top:-3px;inset-inline-end:-3px;box-shadow:0 0 0 2.5px var(--s)}
.fpr-m[data-state=down] .fpr-pic img,.fpr-m[data-state=idle] .fpr-pic img{filter:grayscale(1);opacity:.55}
.fpr-name{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12.5px;font-weight:600;line-height:1.3}
.fpr-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--l);border:1px solid var(--l);border-radius:.6rem;overflow:hidden}
.fpr-facts>div{background:var(--s);padding:.65rem .8rem;min-width:0}
@media (prefers-reduced-motion:reduce){.fpr-m{transition:none}.fpr-m:hover{transform:none}}
`;

export const BranchRows = ({
  lanes,
  thumbs,
  lightOf,
  found,
  now,
  canManage,
  onOpen,
  onAdd,
  onLink,
  onSchedule,
  t,
  locale,
}: {
  lanes: Lane[];
  thumbs: Record<MachineLight, string> | null;
  lightOf: (m: ItFpMachineDto) => MachineLight;
  found: Set<string> | null;
  now: number;
  canManage: boolean;
  onOpen: (m: ItFpMachineDto) => void;
  onAdd: (s: ItFpServerDto) => void;
  onLink: (s: ItFpServerDto) => void;
  onSchedule: (s: ItFpServerDto) => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const reduce = usePrefersReducedMotion();
  return (
    <div>
      <style>{CSS}</style>
      {lanes.map((lane) => {
        const server = [...lane.servers].sort(
          (a, b) =>
            Number(b.online) - Number(a.online) || b.lastReportAt.localeCompare(a.lastReportAt),
        )[0];
        const alive = lane.servers.some((s) => s.online);
        const report = lane.servers.reduce((a, s) => (s.lastReportAt > a ? s.lastReportAt : a), '');
        const ago = since(report, now, t, locale) ?? '';
        return (
          <section
            key={lane.key}
            id={laneId(lane.key)}
            tabIndex={-1}
            className="fpr-row outline-none"
            aria-label={lane.label}
          >
            <div className="fpr-head">
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  key={report}
                  className={cn('fps-led', alive && !reduce && 'fps-led-once')}
                  data-s={alive ? 'live' : 'down'}
                  aria-hidden
                />
                <h3 className="truncate text-[16px] font-semibold">{lane.label}</h3>
              </span>
              <span className={cn('text-[12.5px] font-medium', alive ? 'fps-ok' : 'fps-bad')}>
                {alive ? t('it.fp.net.reported', { ago }) : t('it.fp.net.silent', { ago })}
              </span>
              {server?.version && (
                <span className="fps-mono fps-faint text-[12px]">v{server.version}</span>
              )}
              <span className="flex flex-wrap items-center gap-2 sm:ms-auto">
                {server?.schedule != null &&
                  (canManage && server.online ? (
                    <button
                      type="button"
                      className={LINK_BUTTON}
                      onClick={() => onSchedule(server)}
                      aria-label={`${t('it.fp.sched.edit')}: ${lane.label}`}
                      title={t('it.fp.sched.edit')}
                    >
                      <CalendarIcon className="h-4 w-4" />
                      <span>{scheduleText(server.schedule, t)}</span>
                    </button>
                  ) : (
                    <span className="fps-dim inline-flex items-center gap-1.5 text-[12.5px]">
                      <CalendarIcon className="h-4 w-4" />
                      {scheduleText(server.schedule, t)}
                    </span>
                  ))}
                {canManage &&
                  lane.servers
                    .filter((s) => s.branch.id === null || s.branchSource === 'machines')
                    .map((s) => (
                      <FpsButton
                        key={s.serverId}
                        small
                        icon={<LinkIcon className="h-4 w-4" />}
                        onClick={() => onLink(s)}
                      >
                        {t('it.fp.net.link')}
                      </FpsButton>
                    ))}
                {canManage && server?.online && (
                  <FpsButton
                    small
                    icon={<PlusIcon className="h-4 w-4" />}
                    onClick={() => onAdd(server)}
                  >
                    {t('it.fp.addMachine.open')}
                  </FpsButton>
                )}
              </span>
            </div>
            <div className="fpr-icons">
              {lane.machines.map((m) => {
                const light = lightOf(m);
                const s = stopState(light);
                return (
                  <button
                    key={m.key}
                    type="button"
                    className="fpr-m"
                    data-state={s}
                    data-found={found?.has(m.key) ? 'true' : undefined}
                    onClick={() => onOpen(m)}
                    aria-label={`${t('it.fp.openMachine')}: ${m.name}`}
                    title={`${m.name} · ${m.ip}`}
                  >
                    <span className="fpr-pic">
                      {thumbs ? (
                        <img src={thumbs[light]} alt="" draggable={false} />
                      ) : (
                        <span className="fps-skel h-9 w-7" aria-hidden />
                      )}
                      <Led s={s} />
                    </span>
                    <span className="fpr-name">{m.name}</span>
                  </button>
                );
              })}
              {lane.machines.length === 0 && (
                <p className="fps-faint py-2 text-[13px]">{t('it.fp.board.noMachines')}</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
};

/** «Edit name»: the machine's name, changed in place («Mohandessin» → «Mohandessin front door»). */
const NameEditor = ({
  m,
  online,
  onRename,
  t,
}: {
  m: ItFpMachineDto;
  online: boolean;
  onRename: (m: ItFpMachineDto, name: string) => Promise<void>;
  t: T;
}): JSX.Element => {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(m.name);
  const [saving, setSaving] = useState(false);
  const next = name.trim();
  const ok = next.length > 0 && next.length <= 60 && next !== m.name;
  const save = async () => {
    if (!ok) return;
    setSaving(true);
    try {
      await onRename(m, next);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };
  if (!editing) {
    return (
      <div className="flex items-center justify-between gap-3">
        <span className="fps-faint text-[12.5px]">{t('it.fp.panel.nameHint')}</span>
        <button
          type="button"
          className={LINK_BUTTON}
          disabled={!online}
          onClick={() => {
            setName(m.name);
            setEditing(true);
          }}
          title={online ? undefined : t('it.fp.reason.server', { at: '' })}
        >
          <EditIcon className="h-4 w-4" />
          {t('it.fp.panel.rename')}
        </button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Input
        aria-label={t('it.fp.addMachine.name')}
        value={name}
        maxLength={60}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setEditing(false);
          }
        }}
        className="min-w-0 flex-1"
      />
      <FpsButton solid small loading={saving} disabled={!ok} onClick={() => void save()}>
        {t('it.fp.panel.save')}
      </FpsButton>
      <FpsButton small onClick={() => setEditing(false)}>
        {t('it.fp.cancel')}
      </FpsButton>
    </form>
  );
};

/** One machine, opened from its icon: what is known about it and the everyday actions. */
export const MachinePanel = ({
  m,
  thumb,
  why,
  now,
  canOperate,
  canManage,
  syncing,
  onSync,
  onRename,
  onClose,
  t,
  locale,
}: {
  m: ItFpMachineDto | null;
  thumb: string | null;
  why: string | null;
  now: number;
  canOperate: boolean;
  canManage: boolean;
  syncing: boolean;
  onSync: (m: ItFpMachineDto) => void;
  /** Sends the new name to the branch server, which renames the machine there too. */
  onRename: (m: ItFpMachineDto, name: string) => Promise<void>;
  onClose: () => void;
  t: T;
  locale: Locale;
}): JSX.Element | null => {
  if (m === null) return null;
  const st = machineState(m);
  const fmt = (n: number) => formatNumber(n, locale);
  const synced = serverUtc(m.lastSync?.at);
  const busy = !syncing && m.busy > 0;
  const lastSync = m.lastSync;
  const SYNC_STATES = ['succeeded', 'partial', 'queued', 'running', 'failed'];
  const failed = !syncing && !busy && lastSync?.status === 'failed';
  const branch = m.branch.name === null ? m.serverName : m.branch.name[locale] || m.branch.name.en;
  const fact = (label: string, value: string, ltr = false, tone?: 'bad') => (
    <div>
      <p className="fps-label">{label}</p>
      <p
        className={cn(
          'mt-1 truncate text-[14px] font-semibold',
          ltr && 'fps-mono text-start',
          tone === 'bad' && 'fps-bad',
        )}
        dir={ltr ? 'ltr' : undefined}
      >
        {value}
      </p>
    </div>
  );
  return (
    <SideLayer
      open
      onClose={onClose}
      title={m.name}
      description={branch}
      side={locale === 'ar' ? 'left' : 'right'}
    >
      <div className="fps space-y-5">
        {canManage && (
          <NameEditor
            key={m.key}
            m={m}
            online={st.online || m.serverOnline}
            onRename={onRename}
            t={t}
          />
        )}
        <div className="flex items-center gap-4">
          <span className="fpr-pic" style={{ width: '4.5rem', height: '5.25rem' }}>
            {thumb ? <img src={thumb} alt="" draggable={false} /> : null}
            <Led s={st.online ? 'live' : 'down'} />
          </span>
          <div className="min-w-0">
            <p className={cn('text-[15px] font-semibold', st.online ? 'fps-ok' : 'fps-bad')}>
              {st.online ? t('it.fp.state.online') : (why ?? t('it.fp.state.offline'))}
            </p>
            <p className={cn('mt-1 text-[13px]', failed ? 'fps-bad' : 'fps-dim')}>
              {m.role === 'enroll'
                ? t('it.fp.role.enroll')
                : syncing
                  ? t('it.fp.tile.syncing')
                  : busy
                    ? t('it.fp.state.busy')
                    : synced && lastSync && lastSync.status !== 'succeeded'
                      ? // The last sync did not go through: say how it ended, as the machine's page does.
                        `${SYNC_STATES.includes(lastSync.status) ? t(`it.fp.sync.${lastSync.status}`) : lastSync.status} · ${since(synced, now, t, locale) ?? ''}`
                      : synced
                        ? t('it.fp.tile.synced', {
                            time: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
                              hour: '2-digit',
                              minute: '2-digit',
                            }).format(new Date(synced)),
                            ago: since(synced, now, t, locale) ?? '',
                          })
                        : t('it.fp.tile.neverSynced')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canOperate && m.role !== 'enroll' && (
            <SyncButton
              m={m}
              solid
              pressing={syncing}
              disabled={!st.online}
              onSync={() => onSync(m)}
            >
              {t('it.fp.panel.sync')}
            </SyncButton>
          )}
          {canManage && (
            <Link to={`${fpMachinePath(m.key)}?tab=settings`} className={LINK_BUTTON}>
              <CogIcon className="h-4 w-4" />
              {t('it.fp.m.tab.settings')}
            </Link>
          )}
          <Link to={fpMachinePath(m.key)} className={LINK_BUTTON}>
            {t('it.fp.panel.open')}
          </Link>
        </div>
        {canOperate && m.role !== 'enroll' && (
          <SyncBar m={m} pressing={syncing} now={now} t={t} locale={locale} />
        )}

        <div className="fpr-facts">
          {fact(t('it.fp.fact.ip'), `${m.ip}:${String(m.port)}`, true)}
          {fact(t('it.fp.sig.people'), fmt(m.people))}
          {fact(t('it.fp.sig.admins'), fmt(m.admins.length))}
          {fact(
            t('it.fp.fact.lastScan'),
            since(m.lastScanAt, now, t, locale) ?? t('it.fp.m.vitals.noScans'),
          )}
          {fact(
            t('it.fp.panel.clock'),
            clockText(m.clock, t, locale),
            false,
            m.clock && Math.abs(m.clock.driftSeconds) >= 60 ? 'bad' : undefined,
          )}
          {fact(t('it.fp.fact.model'), m.model ?? '—')}
        </div>

        {m.capacity && (
          <div className="space-y-3">
            <p className="fps-label">{t('it.fp.panel.memory')}</p>
            <MemoryBar
              label={t('it.fp.cap.users')}
              used={m.capacity.users}
              cap={m.capacity.usersCap}
              locale={locale}
            />
            <MemoryBar
              label={t('it.fp.cap.fingers')}
              used={m.capacity.fingers}
              cap={m.capacity.fingersCap}
              locale={locale}
            />
            <MemoryBar
              label={t('it.fp.cap.records')}
              used={m.capacity.records}
              cap={m.capacity.recordsCap}
              locale={locale}
            />
          </div>
        )}
      </div>
    </SideLayer>
  );
};
