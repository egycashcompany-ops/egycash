// IT › Fingerprint machines › Leavers check — the pieces the page is made of.
//
// In the module's own «Signal» language (`fp-signal.tsx`): one console panel whose parts share
// their edges, ECMS's slate-and-brand palette, light and dark, Arabic and English. Nothing here
// decides anything — the server decides, and every one of these components is told.
//
// THE ONE RULE THIS FILE EXISTS TO HOLD: a row the server says is blocked cannot be ticked, and it
// says WHY beside the box rather than leaving a dead checkbox. «Select all» reaches the clear
// leavers only — never the last-30-days section, never an unknown — because those two are where a
// wrong exit date and a real person with no ECMS record live.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  IT_FP_LEAVER_QUIET_DAYS,
  itFpLeaverBlockerLabel,
  itFpLeaverTagLabel,
  itFpRemovalStatusLabel,
  type ItFpCheckDto,
  type ItFpLeaverGroup,
  type ItFpLeaverRowDto,
  type ItFpRemovalDto,
  type ItFpSweepReportDto,
  type Locale,
} from '@ecms/contracts';
import { Button } from '../../../shared/ui/Button';
import { StatusBadge, type Tone } from '../../../shared/ui/Badge';
import { Dialog } from '../../../shared/ui/Dialog';
import { Field, Input, Select } from '../../../shared/ui/form';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { cn } from '../../../shared/lib/cn';
import { formatDate, formatDateTime, formatNumber, toReaderNumeral } from '../../../shared/lib/format';
import { AlertIcon, CheckIcon, ChevronIcon, LockIcon } from '../../../shared/ui/icons';
import { NumberedPager } from '../../../shared/ui/NumberedPager';
import { machinesText } from './fp-board';
import type { AdminStep } from '../lib/fp-leaver-admin';
import { automaticCould, currentRemovals, onItsWay, originalText, putBack, reasonText, removedSince, restorable, selectable } from '../lib/fp-leaver-state';

type T = (key: string, params?: Record<string, string | number>) => string;

/** The branch's name as this page shows it, or the branch server's own name when it has none. */
export const branchText = (row: { branch: ItFpLeaverRowDto['branch']; serverName: string }, locale: Locale): string =>
  row.branch.name === null ? row.serverName : row.branch.name[locale] || row.branch.name.en || row.branch.name.ar;

// ── The numbers at the top ────────────────────────────────────────────────────────────────────

const Card = ({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'danger' | 'warning' | 'ok';
}): JSX.Element => (
  <div className="px-4 py-3.5">
    <p className="fps-label">{label}</p>
    <p className={cn('fps-big mt-1', tone === 'danger' && 'fps-bad', tone === 'warning' && 'fps-wa', tone === 'ok' && 'fps-ok')}>
      {value}
    </p>
    {hint !== undefined && <p className="fps-faint mt-0.5 text-[12px]">{hint}</p>}
  </div>
);

export const LeaverCards = ({ check, t, locale }: { check: ItFpCheckDto; t: T; locale: Locale }): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  const { totals } = check;
  return (
    <div className="grid grid-cols-2 gap-px bg-[var(--l)] sm:grid-cols-3 lg:grid-cols-6">
      <Card label={t('it.fp.lv.card.leavers')} value={n(totals.leavers)} hint={t('it.fp.lv.card.leaversHint', { n: n(totals.ready) })} tone="danger" />
      <Card label={t('it.fp.lv.card.recent')} value={n(totals.recentExits)} hint={t('it.fp.lv.card.recentHint')} tone="warning" />
      <Card label={t('it.fp.lv.card.unknown')} value={n(totals.unknown)} hint={t('it.fp.lv.card.unknownHint')} />
      <Card
        label={t('it.fp.lv.card.scanning')}
        value={n(totals.unknownScanning)}
        hint={t('it.fp.lv.card.scanningHint', { days: n(IT_FP_LEAVER_QUIET_DAYS) })}
        {...(totals.unknownScanning > 0 ? { tone: 'warning' as const } : {})}
      />
      <Card label={t('it.fp.lv.card.test')} value={n(totals.testEntries)} hint={t('it.fp.lv.card.testHint')} />
      <Card label={t('it.fp.lv.card.machines')} value={n(totals.machines)} hint={t('it.fp.lv.card.machinesHint', { n: n(totals.branches) })} />
    </div>
  );
};

/** One line per machine: how many it holds, when its list was read, and whether that is too old. */
export const MachineStrip = ({
  check,
  t,
  locale,
  onSync,
  syncing,
}: {
  check: ItFpCheckDto;
  t: T;
  locale: Locale;
  onSync: ((machineKey: string) => void) | null;
  syncing: (machineKey: string) => boolean;
}): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  return (
    <div className="px-4 py-3.5">
      <p className="fps-label">{t('it.fp.lv.machines')}</p>
      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {check.machines.map((m) => (
          <li key={m.machineKey} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-[var(--l)] px-2.5 py-2 text-[13px]">
            <span className="min-w-0 flex-1 truncate font-medium">{m.machineName}</span>
            <span className="fps-mono fps-dim">{t('it.fp.lv.ofPeople', { n: n(m.leavers + m.recentExits), total: n(m.people) })}</span>
            {m.stale ? (
              <span className="fps-wa inline-flex items-center gap-1 text-[12px]">
                <AlertIcon className="h-3.5 w-3.5" />
                {t('it.fp.lv.stale', { at: formatDateTime(m.peopleAt, locale) })}
              </span>
            ) : (
              <span className="fps-faint text-[12px]">{t('it.fp.lv.readAt', { at: formatDateTime(m.peopleAt, locale) })}</span>
            )}
            {onSync !== null && m.serverOnline && (
              <Button variant="ghost" size="sm" loading={syncing(m.machineKey)} onClick={() => onSync(m.machineKey)}>
                {t('it.fp.sync')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {check.skipped.length > 0 && (
        <p className="fps-faint mt-2 text-[12px]">
          {t('it.fp.lv.skipped')} {check.skipped.map((s) => `${s.machineName} (${t(`it.fp.lv.skip.${s.reason}`)})`).join(' · ')}
        </p>
      )}
    </div>
  );
};

// ── Which branch, which machine ───────────────────────────────────────────────────────────────

export interface CheckBranch {
  /** The same value the branch filter holds. */
  id: string;
  label: string;
  machines: ItFpCheckDto['machines'];
}

/** The machines this check read, gathered by branch, in the order the server sent them. */
export const branchesOf = (check: ItFpCheckDto, locale: Locale): CheckBranch[] => {
  // A machine whose branch is not set goes by its branch server's name, which only the rows carry.
  const serverOf = new Map(check.rows.map((r) => [r.machineKey, r.serverName]));
  const seen = new Map<string, CheckBranch>();
  for (const m of check.machines) {
    const server = serverOf.get(m.machineKey) ?? m.machineName;
    const id = m.branch.id ?? `server:${server}`;
    const have = seen.get(id) ?? { id, label: branchText({ branch: m.branch, serverName: server }, locale), machines: [] };
    seen.set(id, { ...have, machines: [...have.machines, m] });
  }
  return [...seen.values()];
};

/**
 * Branches first. Pressing one opens its machines, and pressing a machine keeps only its people in
 * the list below; pressing the chosen one again lets go of it. The choice IS the page's filter, so
 * this, the two lists in the filter bar and the table can never say different things.
 */
export const BranchPicker = ({
  check,
  value,
  onChange,
  onSync,
  syncing,
  picture,
  t,
  locale,
}: {
  check: ItFpCheckDto;
  value: LeaverFilterState;
  onChange: (next: LeaverFilterState) => void;
  onSync: ((machineKey: string) => void) | null;
  syncing: (machineKey: string) => boolean;
  picture: (of: 'branch' | 'machine', online: boolean) => ReactNode;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  const branches = useMemo(() => branchesOf(check, locale), [check, locale]);
  const open = branches.find((b) => b.id === value.branch);
  return (
    <div className="lv-pick">
      <div className="lv-branches">
        {branches.map((b) => {
          const on = b.id === value.branch;
          const old = b.machines.filter((m) => m.stale).length;
          return (
            <button
              key={b.id}
              type="button"
              className="lv-branch"
              aria-expanded={on}
              aria-controls="lv-machines"
              onClick={() => onChange({ ...value, branch: on ? '' : b.id, machine: '' })}
            >
              {picture('branch', b.machines.some((m) => m.serverOnline))}
              <span className="min-w-0 flex-1">
                <b className="truncate">{b.label}</b>
                <span className="lv-2">
                  {machinesText(b.machines.length, t, locale)} · {t('it.fp.peopleCount', { n: n(b.machines.reduce((a, m) => a + m.people, 0)) })}
                </span>
              </span>
              {old > 0 && <i className="lv-old" title={t('it.fp.lv.staleWarn', { n: n(old) })} />}
              <ChevronIcon className="lv-chev" />
            </button>
          );
        })}
      </div>
      <div id="lv-machines">
        {open !== undefined && (
          <ul className="lv-machines" aria-label={open.label}>
            {open.machines.map((m) => {
              const on = m.machineKey === value.machine;
              return (
                <li key={m.machineKey} data-on={on}>
                  <button type="button" aria-pressed={on} onClick={() => onChange({ ...value, machine: on ? '' : m.machineKey })}>
                    <span className="lv-dot" aria-hidden>
                      {on && <CheckIcon className="h-3 w-3" />}
                    </span>
                    {picture('machine', m.serverOnline)}
                    <span className="min-w-0 flex-1">
                      <b className="truncate">{m.machineName}</b>
                      <span className={cn('lv-2', m.stale && 'lv-warnt')}>{t(m.stale ? 'it.fp.lv.stale' : 'it.fp.lv.readAt', { at: formatDateTime(m.peopleAt, locale) })}</span>
                    </span>
                    <span className="lv-nums">
                      {m.leavers > 0 && (
                        <span>
                          {t('it.fp.lv.card.leavers')} <b>{n(m.leavers)}</b>
                        </span>
                      )}
                      {m.unknown > 0 && (
                        <span>
                          {t('it.fp.lv.card.unknown')} <b>{n(m.unknown)}</b>
                        </span>
                      )}
                      <span>{t('it.fp.peopleCount', { n: n(m.people) })}</span>
                    </span>
                  </button>
                  {onSync !== null && m.serverOnline && (
                    <Button variant="secondary" size="sm" loading={syncing(m.machineKey)} onClick={() => onSync(m.machineKey)}>
                      {t('it.fp.sync')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

// ── The filters ───────────────────────────────────────────────────────────────────────────────

export interface LeaverFilterState {
  machine: string;
  branch: string;
  year: string;
  search: string;
}

export const EMPTY_FILTERS: LeaverFilterState = { machine: '', branch: '', year: '', search: '' };

/** What the numbers above the list count: the machines chosen in step 1, or every one when none is. */
export interface LeaverScope {
  /** The chosen machine's or branch's name; null = everything. */
  name: string | null;
  kind: 'all' | 'branch' | 'machine';
  machines: number;
  online: boolean;
  people: number;
  leavers: number;
  recentExits: number;
  unknown: number;
  unknownScanning: number;
  ready: number;
}

/**
 * The counts for the chosen branch or machine. The three groups come from the machines' own counts,
 * which are whole even when the list of rows was cut short; what only a row knows is read from the
 * rows — as this page shows them now, so one whose admin role was just taken off counts as ready.
 */
export const leaverScope = (check: ItFpCheckDto, rows: readonly ItFpLeaverRowDto[], f: LeaverFilterState, locale: Locale): LeaverScope => {
  const branch = f.branch === '' ? null : (branchesOf(check, locale).find((b) => b.id === f.branch) ?? null);
  const inBranch = f.branch === '' ? check.machines : (branch?.machines ?? []);
  const machines = f.machine === '' ? inBranch : inBranch.filter((m) => m.machineKey === f.machine);
  const keys = new Set(machines.map((m) => m.machineKey));
  const own = rows.filter((r) => keys.has(r.machineKey));
  const sum = (of: 'people' | 'leavers' | 'recentExits' | 'unknown'): number => machines.reduce((a, m) => a + m[of], 0);
  return {
    name: f.machine !== '' ? (machines[0]?.machineName ?? null) : (branch?.label ?? null),
    kind: f.machine !== '' ? 'machine' : f.branch !== '' ? 'branch' : 'all',
    machines: machines.length,
    online: machines.some((m) => m.serverOnline),
    people: sum('people'),
    leavers: sum('leavers'),
    recentExits: sum('recentExits'),
    unknown: sum('unknown'),
    unknownScanning: own.filter((r) => r.tags.includes('scanningNow')).length,
    ready: own.filter((r) => r.group === 'leaver' && selectable(r, check.checkedAt)).length,
  };
};

/** The years the chosen machines' leavers left in, newest first, with how many in each. */
const exitYearsOf = (check: ItFpCheckDto, f: LeaverFilterState, locale: Locale): [string, number][] => {
  const years = new Map<string, number>();
  for (const r of check.rows) {
    const year = (r.employee?.exitDate ?? '').slice(0, 4);
    if (year !== '' && matchesFilters(r, { ...f, year: '', search: '' }, locale)) years.set(year, (years.get(year) ?? 0) + 1);
  }
  // The chosen year stays in its own list even where it holds nobody.
  if (f.year !== '' && !years.has(f.year)) years.set(f.year, 0);
  return [...years.entries()].sort(([a], [b]) => b.localeCompare(a));
};

/** Does this row survive the filters? Search covers the machine id, the name and the ECMS code. */
export const matchesFilters = (row: ItFpLeaverRowDto, f: LeaverFilterState, locale: Locale): boolean => {
  if (f.machine !== '' && row.machineKey !== f.machine) return false;
  if (f.branch !== '' && (row.branch.id ?? `server:${row.serverName}`) !== f.branch) return false;
  if (f.year !== '' && (row.employee?.exitDate ?? '').slice(0, 4) !== f.year) return false;
  const q = f.search.trim().toLowerCase();
  if (q === '') return true;
  const hay = [
    row.personId,
    row.personName ?? '',
    row.employee?.code ?? '',
    row.employee?.name.ar ?? '',
    row.employee?.name.en ?? '',
    row.machineName,
    branchText(row, locale),
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
};

export const LeaverFilters = ({
  check,
  value,
  onChange,
  t,
  locale,
}: {
  check: ItFpCheckDto;
  value: LeaverFilterState;
  onChange: (next: LeaverFilterState) => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const branches = useMemo(() => {
    const seen = new Map(branchesOf(check, locale).map((b) => [b.id, b.label]));
    for (const r of check.rows) seen.set(r.branch.id ?? `server:${r.serverName}`, branchText(r, locale));
    return [...seen.entries()];
  }, [check, locale]);
  const years = useMemo(() => exitYearsOf(check, value, locale), [check, value, locale]);
  // Once a branch is chosen, only its own machines are offered.
  const machines = value.branch === '' ? check.machines : (branchesOf(check, locale).find((b) => b.id === value.branch)?.machines ?? check.machines);
  return (
    <div className="flex flex-wrap items-end gap-3 px-4 py-3.5">
      <SearchInput
        value={value.search}
        onChange={(search) => onChange({ ...value, search })}
        placeholder={t('it.fp.lv.searchHint')}
        ariaLabel={t('it.fp.lv.searchHint')}
        className="min-w-[14rem] flex-1"
      />
      <Field label={t('it.fp.lv.filter.branch')} htmlFor="lv-branch">
        <Select id="lv-branch" value={value.branch} onChange={(e) => onChange({ ...value, branch: e.target.value, machine: '' })}>
          <option value="">{t('it.fp.lv.filter.all')}</option>
          {branches.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('it.fp.lv.filter.machine')} htmlFor="lv-machine">
        <Select id="lv-machine" value={value.machine} onChange={(e) => onChange({ ...value, machine: e.target.value })}>
          <option value="">{t('it.fp.lv.filter.all')}</option>
          {machines.map((m) => (
            <option key={m.machineKey} value={m.machineKey}>
              {m.machineName}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('it.fp.lv.filter.year')} htmlFor="lv-year">
        <Select id="lv-year" value={value.year} onChange={(e) => onChange({ ...value, year: e.target.value })}>
          <option value="">{t('it.fp.lv.filter.all')}</option>
          {years.map(([year, count]) => (
            <option key={year} value={year}>
              {toReaderNumeral(Number(year), locale)} ({formatNumber(count, locale)})
            </option>
          ))}
        </Select>
      </Field>
      {(value.machine !== '' || value.branch !== '' || value.year !== '' || value.search !== '') && (
        <Button variant="ghost" size="sm" onClick={() => onChange(EMPTY_FILTERS)}>
          {t('it.fp.lv.filter.clear')}
        </Button>
      )}
    </div>
  );
};

// ── The table ─────────────────────────────────────────────────────────────────────────────────

const Chip = ({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'warning' | 'danger' }): JSX.Element => (
  <span
    className="fp-box inline-block rounded-full px-1.5 py-0.5 text-[11px] leading-tight"
    data-t={tone === 'danger' ? 'bad' : tone === 'warning' ? 'warn' : undefined}
  >
    {children}
  </span>
);

/** Why this row's box is off — the first blocker, in words, with its way out. */
export const blockedText = (row: ItFpLeaverRowDto, t: T): string | null => {
  const first = row.blockers[0];
  return first === undefined ? null : t(`it.fp.lv.block.${first}`);
};

/** Amber only where it waits on somebody: an approval, or a branch or a machine that is not answering. */
const removalTone = (r: ItFpRemovalDto): Tone =>
  r.status === 'done'
    ? r.restoring
      ? 'brand'
      : r.restoredAt !== null
        ? 'neutral'
        : 'success'
    : r.status === 'failed'
      ? 'danger'
      : r.status === 'pendingApproval' || (r.status === 'waiting' && WAITS_ON_SOMEBODY.has(r.reason ?? ''))
        ? 'warning'
        : r.status === 'backingUp' || r.status === 'commanded'
          ? 'brand'
          : 'neutral';
const WAITS_ON_SOMEBODY: ReadonlySet<string> = new Set(['waitingBranch', 'waitingMachine', 'waitingAgain', 'notConfirmed']);

type Lamp = 'ok' | 'warn' | 'bad' | 'br' | 'none';
const LAMP: Partial<Record<Tone, Lamp>> = { success: 'ok', warning: 'warn', danger: 'bad', brand: 'br' };

/** One state in two lines at most: a lamp and the fact, then what to do about it. */
export const StateCell = ({ lamp, text, hint, children }: { lamp: Lamp; text: string; hint?: string | null; children?: ReactNode }): JSX.Element => (
  <span className="lv-st" data-t={lamp}>
    <i aria-hidden />
    <span className="min-w-0">
      <b>{text}</b>
      {hint != null && hint !== '' && <span className="lv-2">{hint}</span>}
      {children}
    </span>
  </span>
);

/** The text as the branch server or ECMS wrote it, in English, one press away from what it means. */
export const Details = ({ text, t }: { text: string | null; t: T }): JSX.Element | null =>
  text === null || text === '' ? null : (
    <details className="lv-2">
      <summary className="cursor-pointer underline">{t('it.fp.lv.details')}</summary>
      <bdi dir="ltr" lang="en" className="mt-1 block text-start">
        {text}
      </bdi>
    </details>
  );

/** These sentences are written «the fact — the way out»; the dash is where the second line starts. */
export const twoLines = (sentence: string): { text: string; hint: string | null } => {
  const at = sentence.indexOf(' — ');
  return at === -1 ? { text: sentence, hint: null } : { text: sentence.slice(0, at), hint: sentence.slice(at + 3) };
};

/** A removal's state in one word: one that was undone is said as it stands, not as it was. */
const stateKey = (r: ItFpRemovalDto): string =>
  r.status !== 'done' ? r.status : r.restoring ? 'puttingBack' : putBack(r) ? 'putBack' : 'done';
/** Its reason is said by the state already, or is about what came before it. */
const SAID_BY_STATE: ReadonlySet<string> = new Set(['putBack', 'puttingBack', 'grace']);

/** What is happening to this row right now, if anything is. */
/** `list`: the table it stands in, whose own column already gives the date, or the saved fingerprints. */
const Progress = ({ removal, list, t, locale }: { removal: ItFpRemovalDto; list?: 'pending' | 'history'; t: T; locale: Locale }): JSX.Element => (
  <StateCell
    lamp={LAMP[removalTone(removal)] ?? 'none'}
    text={t(`it.fp.lv.rm.${stateKey(removal)}`)}
    hint={
      [
        list !== 'pending' && removal.dueAt !== null && removal.status === 'scheduled' ? t('it.fp.lv.dueOn', { at: formatDate(removal.dueAt, locale) }) : null,
        SAID_BY_STATE.has(removal.reason ?? '') || (list === 'history' && removal.reason === 'removed') ? null : reasonText(removal, t),
      ]
        .filter((x) => x !== null)
        .join(' · ') || null
    }
  >
    <Details text={originalText(removal)} t={t} />
  </StateCell>
);

/** Who put them back, and when; every time, oldest first. */
const Restores = ({ removal, t, locale }: { removal: ItFpRemovalDto; t: T; locale: Locale }): JSX.Element => (
  <>
    {[
      ...removal.earlierRestores.map((x) => ({ at: x.at, who: x.by.name })),
      ...(removal.restoredAt === null ? [] : [{ at: removal.restoredAt, who: removal.restoredBy?.name ?? null }]),
    ].map((x) => (
      <span key={x.at} className="lv-2">
        {t('it.fp.lv.restoredBy', { who: x.who ?? '—', at: formatDateTime(x.at, locale) })}
      </span>
    ))}
  </>
);

/** A rule holds them now, and the last removal failed all the same: both are said. */
const FailedBefore = ({ removal, t }: { removal: ItFpRemovalDto; t: T }): JSX.Element | null =>
  removal.status !== 'failed' ? null : (
    <>
      <span className="lv-2 lv-bad">
        {t('it.fp.lv.rm.failed')}: {reasonText(removal, t)}
      </span>
      <Details text={originalText(removal)} t={t} />
    </>
  );

/** Put back by an admin: the automatic mode leaves them, and this is where that is undone. */
const Hold = ({ row, onClear, busy, t }: { row: ItFpLeaverRowDto; onClear: ((removalId: string) => void) | null; busy: boolean; t: T }): JSX.Element | null => {
  const hold = row.autoHold;
  if (hold === null || !automaticCould(row)) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="lv-2">{t('it.fp.lv.hold')}</span>
      {onClear !== null && (
        <Button
          variant="secondary"
          size="sm"
          loading={busy}
          onClick={() => onClear(hold.removalId)}
          aria-label={`${t('it.fp.lv.unskip')}: ${row.personName ?? row.personId}`}
        >
          {t('it.fp.lv.unskip')}
        </Button>
      )}
    </span>
  );
};

/**
 * What a row says of its person. In this order: on its way now; removed since the check; what a
 * rule holds them for; then what was done before, which is history and holds nothing.
 */
const RowState = ({ row, checkedAt, t, locale }: { row: ItFpLeaverRowDto; checkedAt: string; t: T; locale: Locale }): JSX.Element => {
  const r = row.removal;
  const blocked = blockedText(row, t);
  if (r !== null && (onItsWay(r) || removedSince(row, checkedAt))) return <Progress removal={r} t={t} locale={locale} />;
  if (blocked !== null) {
    return (
      <StateCell lamp="warn" {...twoLines(blocked)}>
        {r !== null && <Restores removal={r} t={t} locale={locale} />}
        {r !== null && <FailedBefore removal={r} t={t} />}
      </StateCell>
    );
  }
  if (r?.status === 'done') {
    return putBack(r) || r.restoring ? (
      <StateCell lamp={r.restoring ? 'br' : 'none'} text={t(`it.fp.lv.rm.${stateKey(r)}`)} hint={r.restoring || r.restoredAt !== null ? null : reasonText(r, t)}>
        <Restores removal={r} t={t} locale={locale} />
      </StateCell>
    ) : (
      // Removed once, and on the machine's list all the same: registered there again.
      <StateCell lamp="none" text={t('it.fp.lv.again')} hint={t('it.fp.lv.againHint', { at: formatDateTime(r.finishedAt, locale) })} />
    );
  }
  if (r !== null) return <Progress removal={r} t={t} locale={locale} />;
  if (!row.serverOnline) return <StateCell lamp="none" {...twoLines(t('it.fp.lv.willQueue'))} />;
  return <StateCell lamp="ok" text={t('it.fp.lv.ready')} />;
};

/** Who, on which machine: the same face as the people table on a machine's own page. */
const PersonCell = ({
  id,
  name,
  machine,
  admin = false,
  htmlFor,
  children,
  t,
}: {
  id: string;
  name: string | null;
  machine: string;
  admin?: boolean;
  htmlFor?: string;
  children?: ReactNode;
  t: T;
}): JSX.Element => {
  const Name = htmlFor === undefined ? 'span' : 'label';
  return (
    <div className="flex items-center gap-3">
      <span className="fpx-av" data-admin={admin ? 'true' : undefined} data-none={name === null ? 'true' : undefined} aria-hidden>
        {(name ?? '#').trim().charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Name className={cn('lv-who', htmlFor !== undefined && 'cursor-pointer')} {...(htmlFor === undefined ? {} : { htmlFor })}>
            {name ?? t('it.fp.lv.noName')}
          </Name>
          {children}
        </span>
        <span className="lv-2">
          <bdi className="lv-id">{id}</bdi> · <bdi>{machine}</bdi>
        </span>
      </div>
    </div>
  );
};

/**
 * A machine admin cannot be removed until the role is taken off, and that is done from here: the
 * button, then how it is going. Once the machine has answered, the row is an ordinary one again.
 */
const AdminCell = ({ row, step, onRemove, t }: { row: ItFpLeaverRowDto; step: AdminStep | null; onRemove: (() => void) | null; t: T }): JSX.Element => {
  if (step?.at === 'open') return <StateCell lamp="br" text={t('it.fp.lv.admin.open')} hint={t('it.fp.lv.admin.openHint')} />;
  const said = twoLines(t('it.fp.lv.block.admin'));
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {step?.at === 'failed' ? (
        <StateCell lamp="bad" text={t('it.fp.lv.admin.failed')} hint={step.message} />
      ) : (
        <StateCell lamp="warn" text={said.text} hint={onRemove === null ? said.hint : null} />
      )}
      {onRemove !== null && (
        <Button variant="secondary" size="sm" onClick={onRemove} aria-label={`${t('it.fp.lv.admin.go')}: ${row.personName ?? row.personId}`}>
          {t('it.fp.lv.admin.go')}
        </Button>
      )}
      {row.removal?.status === 'failed' && (
        <span className="basis-full">
          <FailedBefore removal={row.removal} t={t} />
        </span>
      )}
    </span>
  );
};

const PAGE_SIZE = 10;

/** A page of a list that can hold thousands. The choice of rows is kept across pages by the caller. */
const usePaged = <R,>(rows: R[]): { slice: R[]; pager: JSX.Element | null } => {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(page, pages);
  return {
    slice: rows.slice((at - 1) * size, at * size),
    pager:
      rows.length <= PAGE_SIZE ? null : (
        <div className="lv-pager">
          <NumberedPager
            meta={{ page: at, pageSize: size, totalItems: rows.length, totalPages: pages }}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setSize(next);
              setPage(1);
            }}
          />
        </div>
      ),
  };
};

/** The flags that say something the row's own columns do not say already. */
const flagsToShow = (row: ItFpLeaverRowDto): ItFpLeaverRowDto['tags'] =>
  row.tags.filter(
    (tag) =>
      !(tag === 'neverScanned' && row.lastScanOnMachineAt === null) &&
      !(tag === 'scanningNow' && row.blockers[0] === 'recentScan') &&
      !(tag === 'leftRecently' && row.group === 'recentExit') &&
      !(tag === 'possibleNameMatch' && row.nameGuesses.length > 0),
  );
const SCAN_FLAGS: ReadonlySet<string> = new Set(['scannedAfterExit', 'scanningNow', 'neverScanned']);

export const LeaverTable = ({
  rows,
  group,
  picked,
  onPick,
  canManage,
  t,
  locale,
  onRetry,
  onClearHold,
  retrying,
  adminSteps,
  onRemoveAdmin,
  checkedAt,
}: {
  rows: ItFpLeaverRowDto[];
  group: ItFpLeaverGroup;
  picked: ReadonlySet<string>;
  onPick: (rowKey: string, on: boolean) => void;
  canManage: boolean;
  t: T;
  locale: Locale;
  onRetry: (id: string) => void;
  /** «Undo the skip» on somebody an admin put back. */
  onClearHold: (removalId: string) => void;
  retrying: (id: string) => boolean;
  /** How taking the admin role off is going, by row. */
  adminSteps: ReadonlyMap<string, AdminStep>;
  /** Null for a reader, who is told what holds the row and given no button. */
  onRemoveAdmin: ((row: ItFpLeaverRowDto) => void) | null;
  /** When the list was read: a removal that finished after it took the person off the machine. */
  checkedAt: string;
}): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  const { slice, pager } = usePaged(rows);
  if (rows.length === 0) {
    return <p className="fps-faint px-4 py-10 text-center text-[13px]">{t(`it.fp.lv.empty.${group}`)}</p>;
  }
  return (
    <>
      <div className="overflow-x-auto">
        <table className="fpx-tbl lv-tbl min-w-[54rem]">
          <thead>
            <tr>
              {/* No tick column at all for a reader: a column of checkboxes that refuse every press
                  reads as something broken rather than as something they may not do. */}
              {canManage && (
                <th scope="col" className="lv-tick">
                  <span className="sr-only">{t('it.fp.lv.pick')}</span>
                </th>
              )}
              <th scope="col">{t('it.fp.lv.col.onMachine')}</th>
              {group === 'unknown' ? (
                <th scope="col">{t('it.fp.lv.col.guess')}</th>
              ) : (
                <>
                  <th scope="col">{t('it.fp.lv.col.employee')}</th>
                  <th scope="col">{t('it.fp.lv.col.exit')}</th>
                </>
              )}
              <th scope="col">{t('it.fp.lv.col.branch')}</th>
              <th scope="col">{t('it.fp.lv.col.lastScan')}</th>
              <th scope="col">{t('it.fp.lv.col.state')}</th>
            </tr>
          </thead>
          <tbody>
            {slice.map((row) => {
              const blocked = blockedText(row, t);
              // Only a removal on its way locks a row. One that is over is history, whatever it came to.
              const open = onItsWay(row.removal);
              const gone = removedSince(row, checkedAt);
              const free = canManage && selectable(row, checkedAt);
              const removal = row.removal;
              const flags = flagsToShow(row);
              const boxId = `lv-${row.rowKey}`;
              return (
                <tr key={row.rowKey} data-picked={picked.has(row.rowKey) ? 'true' : undefined}>
                  {canManage && (
                    <td className="lv-tick">
                      {free ? (
                        <input
                          type="checkbox"
                          id={boxId}
                          className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600"
                          checked={picked.has(row.rowKey)}
                          onChange={(e) => onPick(row.rowKey, e.target.checked)}
                          aria-label={t('it.fp.lv.pickOne', { id: row.personId })}
                        />
                      ) : gone ? null : (
                        // Not a dead checkbox: a lock, and the State column says what is holding it.
                        <span title={blocked ?? undefined} aria-hidden>
                          <LockIcon className="h-4 w-4" />
                        </span>
                      )}
                    </td>
                  )}
                  <td>
                    <PersonCell
                      id={row.personId}
                      name={row.personName}
                      machine={row.machineName}
                      admin={row.admin}
                      {...(free ? { htmlFor: boxId } : {})}
                      t={t}
                    >
                      {row.admin && row.blockers[0] !== 'admin' && <Chip>{t('it.fp.lv.admin')}</Chip>}
                      {flags
                        .filter((tag) => !SCAN_FLAGS.has(tag))
                        .map((tag) => (
                          <Chip key={tag} tone={tag === 'leftRecently' ? 'warning' : 'neutral'}>
                            {t(`it.fp.lv.tag.${tag}`)}
                          </Chip>
                        ))}
                    </PersonCell>
                  </td>
                  {group === 'unknown' ? (
                    <td>
                      {row.nameGuesses.length === 0 ? (
                        <span className="lv-none">{t('it.fp.lv.noGuess')}</span>
                      ) : (
                        <ul>
                          {row.nameGuesses.map((g) => (
                            <li key={g.employeeId}>
                              <bdi className="lv-id">{g.code}</bdi> {g.name}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  ) : (
                    <>
                      <td title={`${t('it.fp.lv.col.matchedBy')}: ${t(`it.fp.lv.by.${row.matchedBy ?? 'none'}`)}`}>
                        <span className="lv-1">{row.employee?.name.ar ?? '—'}</span>
                        <span className="lv-2">
                          <bdi className="lv-id">{row.employee?.code ?? '—'}</bdi>
                          {/* Matched by the enrolment record is the sure way; only the other one is worth a word. */}
                          {row.matchedBy !== 'enrollment' && <> · {t(`it.fp.lv.by.${row.matchedBy ?? 'none'}`)}</>}
                        </span>
                      </td>
                      <td>
                        <span className="lv-1">{formatDate(row.employee?.exitDate, locale)}</span>
                        <span className="lv-2">
                          {[row.employee?.daysSinceExit == null ? null : t('it.fp.lv.daysSince', { n: n(row.employee.daysSinceExit) }), row.employee?.exitType]
                            .filter((x) => x != null && x !== '')
                            .join(' · ') || '—'}
                        </span>
                      </td>
                    </>
                  )}
                  <td>{branchText(row, locale)}</td>
                  <td>
                    {row.lastScanOnMachineAt === null ? (
                      <span className="lv-none">{t('it.fp.lv.never')}</span>
                    ) : (
                      <span className="lv-1">{formatDate(row.lastScanOnMachineAt, locale)}</span>
                    )}
                    {flags
                      .filter((tag) => SCAN_FLAGS.has(tag))
                      .map((tag) => (
                        <span key={tag} className={cn('lv-2', tag !== 'neverScanned' && 'lv-bad')}>
                          {t(`it.fp.lv.tag.${tag}`)}
                        </span>
                      ))}
                  </td>
                  <td>
                    {row.blockers.includes('admin') && !open && !gone ? (
                      <AdminCell
                        row={row}
                        step={adminSteps.get(row.rowKey) ?? null}
                        onRemove={onRemoveAdmin === null ? null : () => onRemoveAdmin(row)}
                        t={t}
                      />
                    ) : removal === null && blocked === null && adminSteps.get(row.rowKey)?.at === 'done' ? (
                      <StateCell lamp="ok" text={t('it.fp.lv.ready')} hint={t('it.fp.lv.admin.done')} />
                    ) : (
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <RowState row={row} checkedAt={checkedAt} t={t} locale={locale} />
                        {free && removal?.status === 'failed' && (
                          <Button variant="secondary" size="sm" loading={retrying(removal.id)} onClick={() => onRetry(removal.id)}>
                            {t('it.fp.lv.retry')}
                          </Button>
                        )}
                      </span>
                    )}
                    {!open && !gone && <Hold row={row} onClear={canManage ? onClearHold : null} busy={row.autoHold !== null && retrying(row.autoHold.removalId)} t={t} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pager}
    </>
  );
};

// ── «Remove selected»: the confirmation ───────────────────────────────────────────────────────

/**
 * The owner has to TYPE the number. Not a flourish: this is the one press on the page that reaches
 * into a door lock, and a typed count is the only confirmation that cannot be given by a reflex —
 * it makes the person read how many people they are about to take off how many machines.
 */
export const ConfirmRemove = ({
  rows,
  open,
  onClose,
  onConfirm,
  busy,
  t,
  locale,
}: {
  rows: ItFpLeaverRowDto[];
  open: boolean;
  onClose: () => void;
  onConfirm: (queueOffline: boolean) => void;
  busy: boolean;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const [typed, setTyped] = useState('');
  // The number is typed for these people: what was typed for the last ones confirms nothing.
  useEffect(() => {
    if (open) setTyped('');
  }, [open]);
  const [queueOffline, setQueueOffline] = useState(true);
  const n = (v: number) => formatNumber(v, locale);
  const byMachine = useMemo(() => {
    const seen = new Map<string, ItFpLeaverRowDto[]>();
    for (const r of rows) seen.set(r.machineName, [...(seen.get(r.machineName) ?? []), r]);
    return [...seen.entries()];
  }, [rows]);
  const offline = rows.filter((r) => !r.serverOnline).length;
  const unknown = rows.filter((r) => r.group === 'unknown').length;
  const ok = typed.trim() === String(rows.length) && rows.length > 0;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('it.fp.lv.confirm.title')}
      description={t('it.fp.lv.confirm.lead', { n: n(rows.length), machines: n(byMachine.length) })}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={!ok} loading={busy} onClick={() => onConfirm(queueOffline)}>
            {t('it.fp.lv.confirm.go', { n: n(rows.length) })}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-[13px]">
        <p className="fp-box rounded-lg px-3 py-2" data-t="warn">
          {t('it.fp.lv.confirm.backup')} {t('it.fp.lv.confirm.turns')}
        </p>
        {unknown > 0 && (
          <p className="fp-box rounded-lg px-3 py-2" data-t="bad">
            {t('it.fp.lv.confirm.unknown', { n: n(unknown) })}
          </p>
        )}
        {byMachine.map(([machine, list]) => (
          <div key={machine}>
            <p className="font-semibold">
              {machine} <span className="fps-faint font-normal">({n(list.length)})</span>
            </p>
            <p className="fps-dim mt-0.5">
              {list
                .slice(0, 40)
                .map((r) => `${r.personId} ${r.personName ?? r.employee?.name.ar ?? ''}`.trim())
                .join(' · ')}
              {list.length > 40 ? ` … +${n(list.length - 40)}` : ''}
            </p>
          </div>
        ))}
        {offline > 0 && (
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              id="lv-queue-offline"
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600"
              checked={queueOffline}
              onChange={(e) => setQueueOffline(e.target.checked)}
            />
            <span>{t('it.fp.lv.confirm.queueOffline', { n: n(offline) })}</span>
          </label>
        )}
        <Field label={t('it.fp.lv.confirm.type', { n: n(rows.length) })} htmlFor="lv-typed">
          <Input id="lv-typed" value={typed} inputMode="numeric" autoComplete="off" onChange={(e) => setTyped(e.target.value)} placeholder={String(rows.length)} />
        </Field>
      </div>
    </Dialog>
  );
};

/**
 * Deleting a kept backup — the one act on this page that cannot be undone.
 *
 * It is its own dialog, with the person's own id in it and the words «cannot be undone», because
 * the thing it destroys is a fingerprint template that was deliberately kept forever so a rehire
 * could be put back. Once it is gone that person can only be re-registered at the terminal.
 */
/** «Remove admin role» for one leaver: what it does, and what comes after it. */
export const ConfirmRemoveAdmin = ({
  row,
  stop,
  onlyAdmin,
  checking,
  onClose,
  onConfirm,
  onOpenMachine,
  busy,
  t,
}: {
  row: ItFpLeaverRowDto | null;
  /** Why it cannot be done now, in words; null = it can. */
  stop: string | null;
  /** The machine would be left with no admin: another one is chosen on its own page first. */
  onlyAdmin: boolean;
  checking: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onOpenMachine: () => void;
  busy: boolean;
  t: T;
}): JSX.Element => {
  const after = row?.blockers.find((b) => b !== 'admin');
  return (
    <Dialog
      open={row !== null}
      onClose={onClose}
      title={t('it.fp.lv.admin.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {onlyAdmin ? (
            <Button onClick={onOpenMachine}>{t('it.fp.lv.admin.openMachine')}</Button>
          ) : (
            <Button loading={busy || checking} disabled={stop !== null} onClick={onConfirm}>
              {t('it.fp.lv.admin.go')}
            </Button>
          )}
        </>
      }
    >
      {row !== null && (
        <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
          {stop !== null ? (
            <p className="fp-box rounded-lg px-3 py-2" data-t="warn" role="status">
              {stop}
            </p>
          ) : (
            <>
              <p>{t('it.fp.lv.admin.body', { name: row.personName ?? t('it.fp.lv.noName'), id: row.personId, machine: row.machineName })}</p>
              <p>{after === undefined ? t('it.fp.lv.admin.then') : t('it.fp.lv.admin.still', { why: t(`it.fp.lv.block.${after}`) })}</p>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
};

export const ConfirmDropBackup = ({
  removal,
  onClose,
  onConfirm,
  busy,
  t,
  locale,
}: {
  removal: ItFpRemovalDto | null;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  t: T;
  locale: Locale;
}): JSX.Element => (
  <Dialog
    open={removal !== null}
    onClose={onClose}
    title={t('it.fp.lv.drop.title')}
    description={
      removal === null
        ? ''
        : t('it.fp.lv.drop.lead', {
            id: removal.userId,
            who: removal.personName ?? removal.employeeCode ?? removal.userId,
            n: formatNumber(removal.backupFingers ?? 0, locale),
          })
    }
    footer={
      <>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button variant="danger" loading={busy} onClick={onConfirm}>
          {t('it.fp.lv.drop.go')}
        </Button>
      </>
    }
  >
    <p className="fp-box rounded-lg px-3 py-2 text-[13px]" data-t="bad">
      {t('it.fp.lv.drop.warn')}
    </p>
  </Dialog>
);

// ── The automatic mode ────────────────────────────────────────────────────────────────────────

export const PolicyStrip = ({
  check,
  t,
  locale,
  onOpen,
  onDryRun,
  dryRunning,
}: {
  check: ItFpCheckDto;
  t: T;
  locale: Locale;
  onOpen: (() => void) | null;
  onDryRun: (() => void) | null;
  dryRunning: boolean;
}): JSX.Element => {
  const p = check.policy;
  const n = (v: number) => formatNumber(v, locale);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <StatusBadge
        tone={p.enabled ? (p.dryRun ? 'warning' : 'success') : 'neutral'}
        label={p.enabled ? (p.dryRun ? t('it.fp.lv.auto.dry') : t('it.fp.lv.auto.on')) : t('it.fp.lv.auto.off')}
      />
      <span className="fps-dim text-[13px]">{t('it.fp.lv.auto.lead')}</span>
      {p.enabled && (
        <span className="fps-faint text-[12px]">{t('it.fp.lv.auto.terms', { grace: n(p.graceDays), limit: n(p.runLimit) })}</span>
      )}
      {/* The per-branch switch is off everywhere until a branch is ticked, so a master switch with
          an empty list would act nowhere. The page says that rather than letting it look live. */}
      {p.enabled && p.branchIds.length === 0 && (
        <span className="fps-wa inline-flex items-center gap-1 text-[12px]">
          <AlertIcon className="h-3.5 w-3.5" />
          {t('it.fp.lv.auto.noBranch')}
        </span>
      )}
      {p.updatedBy !== null && p.updatedAt !== null && (
        <span className="fps-faint text-[12px]">
          {t('it.fp.lv.auto.changedBy', { who: p.updatedBy.name ?? '—', at: formatDateTime(p.updatedAt, locale) })}
        </span>
      )}
      <span className="ms-auto flex flex-wrap gap-2">
        {onDryRun !== null && (
          <Button variant="ghost" size="sm" loading={dryRunning} onClick={onDryRun}>
            {t('it.fp.lv.auto.runNow')}
          </Button>
        )}
        {onOpen !== null && (
          <Button variant="ghost" size="sm" onClick={onOpen}>
            {t('it.fp.lv.auto.change')}
          </Button>
        )}
      </span>
    </div>
  );
};

/** What the rehearsal came to. It wrote nothing, and the wording says so in those words. */
export const DryRunReport = ({ report, t, locale }: { report: ItFpSweepReportDto; t: T; locale: Locale }): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  return (
    <div className="fps-wa flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[13px]">
      <AlertIcon className="h-4 w-4 flex-none" />
      <span className="font-semibold">{t('it.fp.lv.dry.title')}</span>
      <span>{t('it.fp.lv.dry.body', { n: n(report.considered), branches: n(report.branches) })}</span>
      <span className="fps-faint">{t('it.fp.lv.dry.nothing')}</span>
    </div>
  );
};

export const PolicyDialog = ({
  policy,
  branches,
  open,
  onClose,
  onSave,
  busy,
  t,
  locale,
}: {
  policy: ItFpCheckDto['policy'];
  /** The branches this reader can see, for the per-branch switch. */
  branches: { id: string; name: string }[];
  open: boolean;
  onClose: () => void;
  onSave: (next: { enabled: boolean; graceDays: number; runLimit: number; dryRun: boolean; branchIds: string[] }) => void;
  busy: boolean;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const [enabled, setEnabled] = useState(policy.enabled);
  const [dryRun, setDryRun] = useState(policy.dryRun);
  const [graceDays, setGraceDays] = useState(String(policy.graceDays));
  const [runLimit, setRunLimit] = useState(String(policy.runLimit));
  const [branchIds, setBranchIds] = useState<readonly string[]>(policy.branchIds);
  const grace = Number(graceDays);
  const limit = Number(runLimit);
  const ok = Number.isInteger(grace) && grace >= 0 && grace <= 180 && Number.isInteger(limit) && limit >= 1 && limit <= 500;
  const toggleBranch = (id: string, on: boolean) =>
    setBranchIds((s) => (on ? [...new Set([...s, id])] : s.filter((b) => b !== id)));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('it.fp.lv.auto.settings')}
      description={t('it.fp.lv.auto.help')}
      tall
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={!ok}
            loading={busy}
            onClick={() => onSave({ enabled, graceDays: grace, runLimit: limit, dryRun, branchIds: [...branchIds] })}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-[13px]">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            id="lv-auto-enabled"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>
            <span className="font-semibold">{t('it.fp.lv.auto.switch')}</span>
            <span className="fps-dim block">{t('it.fp.lv.auto.switchHint')}</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            id="lv-auto-dry"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
          />
          <span>
            <span className="font-semibold">{t('it.fp.lv.auto.dryRun')}</span>
            <span className="fps-dim block">{t('it.fp.lv.auto.dryRunHint')}</span>
          </span>
        </label>
        <fieldset>
          <legend className="text-[13px] font-semibold">{t('it.fp.lv.auto.branches')}</legend>
          <p className="fps-dim mb-1.5 text-[12px]">{t('it.fp.lv.auto.branchesHint')}</p>
          {branches.length === 0 ? (
            <p className="fps-faint text-[12px]">{t('it.fp.lv.auto.noBranchesSeen')}</p>
          ) : (
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {branches.map((b) => (
                <label key={b.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id={`lv-branch-${b.id}`}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600"
                    checked={branchIds.includes(b.id)}
                    onChange={(e) => toggleBranch(b.id, e.target.checked)}
                  />
                  {b.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <Field label={t('it.fp.lv.auto.grace')} htmlFor="lv-grace" hint={t('it.fp.lv.auto.graceHint')}>
          <Input id="lv-grace" value={graceDays} inputMode="numeric" onChange={(e) => setGraceDays(e.target.value)} />
        </Field>
        <Field label={t('it.fp.lv.auto.limit')} htmlFor="lv-limit" hint={t('it.fp.lv.auto.limitHint')}>
          <Input id="lv-limit" value={runLimit} inputMode="numeric" onChange={(e) => setRunLimit(e.target.value)} />
        </Field>
        <p className="fps-faint text-[12px]">{t('it.fp.lv.auto.never', { days: formatNumber(IT_FP_LEAVER_QUIET_DAYS, locale) })}</p>
      </div>
    </Dialog>
  );
};

// ── The queue, the pending list and the history ───────────────────────────────────────────────

export const RemovalTable = ({
  removals,
  known,
  mode,
  search = null,
  canManage,
  t,
  locale,
  busyId,
  onSkip,
  onApprove,
  onRestore,
  onRetry,
  onDropBackup,
}: {
  removals: ItFpRemovalDto[];
  /** Every removal the page knows of, in both lists: what says which one is a person's last. */
  known: readonly ItFpRemovalDto[];
  mode: 'pending' | 'history';
  /** Somebody is being looked for, and how far that is: an empty table then says so. */
  search?: 'looking' | 'failed' | 'over' | null;
  canManage: boolean;
  t: T;
  locale: Locale;
  busyId: string | null;
  onSkip: (id: string, on: boolean) => void;
  onApprove: (id: string) => void;
  onRestore: (id: string) => void;
  onRetry: (id: string) => void;
  onDropBackup: (removal: ItFpRemovalDto) => void;
}): JSX.Element => {
  const { slice, pager } = usePaged(removals);
  // The one that counts for each person: an older one is a line of the history and nothing more.
  const current = useMemo(() => new Set([...currentRemovals(known).values()].map((r) => r.id)), [known]);
  const canPutBack = useMemo(() => restorable(known), [known]);
  if (removals.length === 0) {
    // The page says a search that failed, above this.
    if (search === 'failed') return <></>;
    return (
      <p className="fps-faint px-4 py-10 text-center text-[13px]" role="status">
        {t(search === null ? `it.fp.lv.empty.${mode}` : search === 'looking' ? 'it.fp.lv.finding' : 'it.fp.lv.empty.found')}
      </p>
    );
  }
  return (
    <>
      <div className="overflow-x-auto">
        <table className="fpx-tbl lv-tbl min-w-[54rem]">
          <thead>
            <tr>
              <th scope="col">{t('it.fp.lv.col.onMachine')}</th>
              <th scope="col">{t('it.fp.lv.col.employee')}</th>
              <th scope="col">{t('it.fp.lv.col.who')}</th>
              <th scope="col">{t('it.fp.lv.col.state')}</th>
              <th scope="col">{mode === 'history' ? t('it.fp.lv.col.backup') : t('it.fp.lv.col.due')}</th>
              {canManage && (
                <th scope="col" className="end">
                  <span className="sr-only">{t('it.fp.m.col.actions')}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {slice.map((r) => (
              <tr key={r.id}>
                <td>
                  <PersonCell id={r.userId} name={r.personName} machine={r.machineName} t={t} />
                </td>
                <td>{r.employeeCode === null ? <span className="lv-none">{t('it.fp.lv.unknownPerson')}</span> : <bdi className="lv-id">{r.employeeCode}</bdi>}</td>
                <td>
                  <span className="lv-1">{r.source === 'auto' ? t('it.fp.lv.byAuto') : (r.requestedBy.name ?? '—')}</span>
                  <span className="lv-2">{formatDateTime(r.createdAt, locale)}</span>
                </td>
                <td>
                  <Progress removal={r} list={mode} t={t} locale={locale} />
                  {r.status === 'done' && (r.restoredAt !== null || r.earlierRestores.length > 0) && (
                    <span className="mt-1 block ps-[17px]">
                      <span className="lv-2">{t('it.fp.lv.againHint', { at: formatDateTime(r.finishedAt, locale) })}</span>
                      <Restores removal={r} t={t} locale={locale} />
                    </span>
                  )}
                </td>
                <td>
                  {mode === 'pending' ? (
                    <span className={r.dueAt === null ? 'lv-none' : 'lv-1'}>{r.dueAt === null ? '—' : formatDate(r.dueAt, locale)}</span>
                  ) : r.backupAt === null ? (
                    <span className="lv-none">{t('it.fp.lv.noBackup')}</span>
                  ) : (
                    <span className="lv-1">{t('it.fp.lv.backupKept', { n: formatNumber(r.backupFingers ?? 0, locale), at: formatDate(r.backupAt, locale) })}</span>
                  )}
                </td>
                {canManage && (
                  <td className="end">
                    <span className="flex justify-end gap-2">
                      {r.status === 'failed' && current.has(r.id) && (
                        <Button variant="secondary" size="sm" loading={busyId === r.id} onClick={() => onRetry(r.id)}>
                          {t('it.fp.lv.retry')}
                        </Button>
                      )}
                      {r.status === 'pendingApproval' && (
                        <Button variant="secondary" size="sm" loading={busyId === r.id} onClick={() => onApprove(r.id)}>
                          {t('it.fp.lv.approve')}
                        </Button>
                      )}
                      {(['scheduled', 'pendingApproval'].includes(r.status) || (r.status === 'waiting' && r.startedAt === null)) && (
                        <Button variant="secondary" size="sm" loading={busyId === r.id} onClick={() => onSkip(r.id, true)}>
                          {t('it.fp.lv.skip')}
                        </Button>
                      )}
                      {r.status === 'skipped' && (
                        <Button variant="secondary" size="sm" loading={busyId === r.id} onClick={() => onSkip(r.id, false)}>
                          {t('it.fp.lv.unskip')}
                        </Button>
                      )}
                      {mode === 'history' && r.backupAt !== null && r.status === 'done' && (
                        <>
                          {/* An older removal's fingerprints stay kept, and the last one's are what is put back. */}
                          {canPutBack.has(r.id) && (
                            <Button variant="secondary" size="sm" loading={busyId === r.id} disabled={r.restoring} onClick={() => onRestore(r.id)}>
                              {t(r.restoredAt === null ? 'it.fp.lv.restore' : 'it.fp.lv.restoreAgain')}
                            </Button>
                          )}
                          <Button variant="ghost-danger" size="sm" loading={busyId === r.id} onClick={() => onDropBackup(r)}>
                            {t('it.fp.lv.dropBackup')}
                          </Button>
                        </>
                      )}
                    </span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pager}
    </>
  );
};

/** The labels the export shares with the table, so the file reads like what was on screen. */
export const leaverTagText = (row: ItFpLeaverRowDto, locale: Locale): string =>
  row.tags.map((tag) => itFpLeaverTagLabel[tag][locale === 'ar' ? 'ar' : 'en']).join(' | ');

export const leaverBlockerText = (row: ItFpLeaverRowDto, locale: Locale): string =>
  row.blockers.map((b) => itFpLeaverBlockerLabel[b][locale === 'ar' ? 'ar' : 'en']).join(' | ');

export const removalStatusText = (removal: ItFpRemovalDto | null, locale: Locale, t: T): string =>
  removal === null
    ? ''
    : removal.status === 'done' && (removal.restoring || removal.restoredAt !== null)
      ? t(`it.fp.lv.rm.${stateKey(removal)}`)
      : itFpRemovalStatusLabel[removal.status][locale === 'ar' ? 'ar' : 'en'];

/** Why, with the original text after it where that says more: a file has no «details» to open. */
export const removalReasonText = (removal: ItFpRemovalDto | null, t: T): string =>
  removal === null || SAID_BY_STATE.has(removal.reason ?? '')
    ? ''
    : [...new Set([reasonText(removal, t), originalText(removal)])].filter((x) => x !== null).join(' | ');
