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
import { useMemo, useState, type ReactNode } from 'react';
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
import { AlertIcon } from '../../../shared/ui/icons';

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

// ── The filters ───────────────────────────────────────────────────────────────────────────────

export interface LeaverFilterState {
  machine: string;
  branch: string;
  year: string;
  search: string;
}

export const EMPTY_FILTERS: LeaverFilterState = { machine: '', branch: '', year: '', search: '' };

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
    const seen = new Map<string, string>();
    for (const r of check.rows) seen.set(r.branch.id ?? `server:${r.serverName}`, branchText(r, locale));
    return [...seen.entries()];
  }, [check.rows, locale]);
  return (
    <div className="flex flex-wrap items-end gap-3 px-4 py-3.5">
      <SearchInput
        value={value.search}
        onChange={(search) => onChange({ ...value, search })}
        placeholder={t('it.fp.lv.searchHint')}
        ariaLabel={t('it.fp.lv.searchHint')}
        className="min-w-[14rem] flex-1"
      />
      <Field label={t('it.fp.lv.filter.machine')} htmlFor="lv-machine">
        <Select id="lv-machine" value={value.machine} onChange={(e) => onChange({ ...value, machine: e.target.value })}>
          <option value="">{t('it.fp.lv.filter.all')}</option>
          {check.machines.map((m) => (
            <option key={m.machineKey} value={m.machineKey}>
              {m.machineName}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('it.fp.lv.filter.branch')} htmlFor="lv-branch">
        <Select id="lv-branch" value={value.branch} onChange={(e) => onChange({ ...value, branch: e.target.value })}>
          <option value="">{t('it.fp.lv.filter.all')}</option>
          {branches.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('it.fp.lv.filter.year')} htmlFor="lv-year">
        <Select id="lv-year" value={value.year} onChange={(e) => onChange({ ...value, year: e.target.value })}>
          <option value="">{t('it.fp.lv.filter.all')}</option>
          {check.exitYears.map((y) => (
            <option key={y.year} value={String(y.year)}>
              {toReaderNumeral(y.year, locale)} ({formatNumber(y.count, locale)})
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
    className={cn(
      'inline-block rounded-full px-1.5 py-0.5 text-[11px] leading-tight',
      tone === 'neutral' && 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
      tone === 'warning' && 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
      tone === 'danger' && 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200',
    )}
  >
    {children}
  </span>
);

/** Why this row's box is off — the first blocker, in words, with its way out. */
export const blockedText = (row: ItFpLeaverRowDto, t: T): string | null => {
  const first = row.blockers[0];
  return first === undefined ? null : t(`it.fp.lv.block.${first}`);
};

const removalTone = (status: ItFpRemovalDto['status']): Tone =>
  status === 'done' ? 'success' : status === 'failed' ? 'danger' : status === 'cancelled' || status === 'skipped' ? 'neutral' : 'warning';

/** What is happening to this row right now, if anything is. */
const Progress = ({ removal, t, locale }: { removal: ItFpRemovalDto; t: T; locale: Locale }): JSX.Element => (
  <span className="inline-flex flex-col gap-0.5">
    <StatusBadge tone={removalTone(removal.status)} label={t(`it.fp.lv.rm.${removal.status}`)} />
    {removal.dueAt !== null && removal.status === 'scheduled' && (
      <span className="fps-faint text-[11px]">{t('it.fp.lv.dueOn', { at: formatDate(removal.dueAt, locale) })}</span>
    )}
    {removal.message !== null && <span className="fps-faint max-w-[18rem] text-[11px]">{removal.message}</span>}
  </span>
);

export const LeaverTable = ({
  rows,
  group,
  picked,
  onPick,
  canManage,
  t,
  locale,
  onRetry,
  retrying,
}: {
  rows: ItFpLeaverRowDto[];
  group: ItFpLeaverGroup;
  picked: ReadonlySet<string>;
  onPick: (rowKey: string, on: boolean) => void;
  canManage: boolean;
  t: T;
  locale: Locale;
  onRetry: (id: string) => void;
  retrying: (id: string) => boolean;
}): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  if (rows.length === 0) {
    return <p className="fps-faint px-4 py-8 text-center text-[13px]">{t(`it.fp.lv.empty.${group}`)}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[56rem] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-[var(--l)] text-start">
            {/* No tick column at all for a reader: a column of checkboxes that refuse every press
                reads as something broken rather than as something they may not do. */}
            {canManage && (
              <th scope="col" className="w-10 px-3 py-2">
                <span className="sr-only">{t('it.fp.lv.pick')}</span>
              </th>
            )}
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.onMachine')}
            </th>
            {group === 'unknown' ? (
              <th scope="col" className="px-3 py-2 text-start font-semibold">
                {t('it.fp.lv.col.guess')}
              </th>
            ) : (
              <>
                <th scope="col" className="px-3 py-2 text-start font-semibold">
                  {t('it.fp.lv.col.employee')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">
                  {t('it.fp.lv.col.exit')}
                </th>
              </>
            )}
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.branch')}
            </th>
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.lastScan')}
            </th>
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.state')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const blocked = blockedText(row, t);
            const open = row.removal !== null && !['failed', 'cancelled'].includes(row.removal.status);
            const selectable = canManage && blocked === null && !open;
            return (
              <tr key={row.rowKey} className="border-b border-[var(--l)] align-top last:border-0">
                {canManage && (
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      id={`lv-${row.rowKey}`}
                      className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-40 dark:border-slate-600"
                      checked={picked.has(row.rowKey)}
                      disabled={!selectable}
                      onChange={(e) => onPick(row.rowKey, e.target.checked)}
                      aria-label={t('it.fp.lv.pickOne', { id: row.personId })}
                      title={blocked ?? undefined}
                    />
                  </td>
                )}
                <td className="px-3 py-2.5">
                  <span className="fps-mono block font-semibold">{row.personId}</span>
                  <span className="fps-dim block">{row.personName ?? t('it.fp.lv.noName')}</span>
                  <span className="fps-faint block text-[11px]">{row.machineName}</span>
                  {row.admin && <Chip tone="warning">{t('it.fp.lv.admin')}</Chip>}
                </td>
                {group === 'unknown' ? (
                  <td className="px-3 py-2.5">
                    {row.nameGuesses.length === 0 ? (
                      <span className="fps-faint">{t('it.fp.lv.noGuess')}</span>
                    ) : (
                      <ul className="space-y-0.5">
                        {row.nameGuesses.map((g) => (
                          <li key={g.employeeId}>
                            <span className="fps-mono">{g.code}</span> <span className="fps-dim">{g.name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <span className="mt-1 flex flex-wrap gap-1">
                      {row.tags.map((tag) => (
                        <Chip key={tag} tone={tag === 'scanningNow' ? 'danger' : 'neutral'}>
                          {t(`it.fp.lv.tag.${tag}`)}
                        </Chip>
                      ))}
                    </span>
                  </td>
                ) : (
                  <>
                    <td className="px-3 py-2.5">
                      <span className="fps-mono block">{row.employee?.code ?? '—'}</span>
                      <span className="fps-dim block">{row.employee?.name.ar ?? '—'}</span>
                      <Chip>{t(`it.fp.lv.by.${row.matchedBy ?? 'none'}`)}</Chip>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="fps-mono block">{formatDate(row.employee?.exitDate, locale)}</span>
                      <span className="fps-faint block text-[11px]">
                        {row.employee?.daysSinceExit == null ? '—' : t('it.fp.lv.daysSince', { n: n(row.employee.daysSinceExit) })}
                      </span>
                      <span className="fps-dim block text-[11px]">{row.employee?.exitType ?? '—'}</span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {row.tags.map((tag) => (
                          <Chip key={tag} tone={tag === 'scannedAfterExit' ? 'danger' : tag === 'leftRecently' ? 'warning' : 'neutral'}>
                            {t(`it.fp.lv.tag.${tag}`)}
                          </Chip>
                        ))}
                      </span>
                    </td>
                  </>
                )}
                <td className="px-3 py-2.5">{branchText(row, locale)}</td>
                <td className="fps-mono px-3 py-2.5">
                  {row.lastScanOnMachineAt === null ? (
                    <span className="fps-faint">{t('it.fp.lv.never')}</span>
                  ) : (
                    formatDate(row.lastScanOnMachineAt, locale)
                  )}
                </td>
                <td className="px-3 py-2.5">
                  {row.removal !== null ? (
                    <span className="flex flex-col items-start gap-1">
                      <Progress removal={row.removal} t={t} locale={locale} />
                      {canManage && row.removal.status === 'failed' && (
                        <Button
                          variant="ghost-brand"
                          size="sm"
                          loading={retrying(row.removal.id)}
                          onClick={() => onRetry(row.removal === null ? '' : row.removal.id)}
                        >
                          {t('it.fp.lv.retry')}
                        </Button>
                      )}
                    </span>
                  ) : blocked !== null ? (
                    <span className="fps-wa flex items-start gap-1 text-[12px]">
                      <AlertIcon className="mt-0.5 h-3.5 w-3.5 flex-none" />
                      {blocked}
                    </span>
                  ) : !row.serverOnline ? (
                    <span className="fps-faint text-[12px]">{t('it.fp.lv.willQueue')}</span>
                  ) : (
                    <span className="fps-ok text-[12px]">{t('it.fp.lv.ready')}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
          {t('it.fp.lv.confirm.backup')}
        </p>
        {unknown > 0 && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-red-900 dark:bg-red-900/30 dark:text-red-100">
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
    <p className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-900 dark:bg-red-900/30 dark:text-red-100">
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
  mode,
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
  mode: 'pending' | 'history';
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
  if (removals.length === 0) {
    return <p className="fps-faint px-4 py-8 text-center text-[13px]">{t(`it.fp.lv.empty.${mode}`)}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[52rem] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-[var(--l)]">
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.onMachine')}
            </th>
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.employee')}
            </th>
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.who')}
            </th>
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {t('it.fp.lv.col.state')}
            </th>
            <th scope="col" className="px-3 py-2 text-start font-semibold">
              {mode === 'history' ? t('it.fp.lv.col.backup') : t('it.fp.lv.col.due')}
            </th>
          </tr>
        </thead>
        <tbody>
          {removals.map((r) => (
            <tr key={r.id} className="border-b border-[var(--l)] align-top last:border-0">
              <td className="px-3 py-2.5">
                <span className="fps-mono block font-semibold">{r.userId}</span>
                <span className="fps-dim block">{r.personName ?? t('it.fp.lv.noName')}</span>
                <span className="fps-faint block text-[11px]">{r.machineName}</span>
              </td>
              <td className="fps-mono px-3 py-2.5">{r.employeeCode ?? t('it.fp.lv.unknownPerson')}</td>
              <td className="px-3 py-2.5">
                <span className="block">{r.source === 'auto' ? t('it.fp.lv.byAuto') : (r.requestedBy.name ?? '—')}</span>
                <span className="fps-faint block text-[11px]">{formatDateTime(r.createdAt, locale)}</span>
              </td>
              <td className="px-3 py-2.5">
                <Progress removal={r} t={t} locale={locale} />
                {canManage && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {r.status === 'failed' && (
                      <Button variant="ghost-brand" size="sm" loading={busyId === r.id} onClick={() => onRetry(r.id)}>
                        {t('it.fp.lv.retry')}
                      </Button>
                    )}
                    {r.status === 'pendingApproval' && (
                      <Button variant="ghost-brand" size="sm" loading={busyId === r.id} onClick={() => onApprove(r.id)}>
                        {t('it.fp.lv.approve')}
                      </Button>
                    )}
                    {['scheduled', 'pendingApproval', 'waiting'].includes(r.status) && (
                      <Button variant="ghost-warning" size="sm" loading={busyId === r.id} onClick={() => onSkip(r.id, true)}>
                        {t('it.fp.lv.skip')}
                      </Button>
                    )}
                    {r.status === 'skipped' && (
                      <Button variant="ghost" size="sm" loading={busyId === r.id} onClick={() => onSkip(r.id, false)}>
                        {t('it.fp.lv.unskip')}
                      </Button>
                    )}
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5">
                {mode === 'pending' ? (
                  <span className="fps-mono">{r.dueAt === null ? '—' : formatDate(r.dueAt, locale)}</span>
                ) : (
                  <span className="flex flex-col items-start gap-1">
                    {r.backupAt === null ? (
                      <span className="fps-faint">{t('it.fp.lv.noBackup')}</span>
                    ) : (
                      <>
                        <span className="fps-ok text-[12px]">
                          {t('it.fp.lv.backupKept', { n: formatNumber(r.backupFingers ?? 0, locale), at: formatDate(r.backupAt, locale) })}
                        </span>
                        {r.restoredAt !== null && (
                          <span className="fps-faint text-[11px]">
                            {t('it.fp.lv.restoredBy', { who: r.restoredBy?.name ?? '—', at: formatDateTime(r.restoredAt, locale) })}
                          </span>
                        )}
                        {canManage && r.status === 'done' && (
                          <span className="flex flex-wrap gap-1">
                            <Button variant="ghost-brand" size="sm" loading={busyId === r.id} onClick={() => onRestore(r.id)}>
                              {t('it.fp.lv.restore')}
                            </Button>
                            <Button variant="ghost-danger" size="sm" loading={busyId === r.id} onClick={() => onDropBackup(r)}>
                              {t('it.fp.lv.dropBackup')}
                            </Button>
                          </span>
                        )}
                      </>
                    )}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** The labels the export shares with the table, so the file reads like what was on screen. */
export const leaverTagText = (row: ItFpLeaverRowDto, locale: Locale): string =>
  row.tags.map((tag) => itFpLeaverTagLabel[tag][locale === 'ar' ? 'ar' : 'en']).join(' | ');

export const leaverBlockerText = (row: ItFpLeaverRowDto, locale: Locale): string =>
  row.blockers.map((b) => itFpLeaverBlockerLabel[b][locale === 'ar' ? 'ar' : 'en']).join(' | ');

export const removalStatusText = (removal: ItFpRemovalDto | null, locale: Locale): string =>
  removal === null ? '' : itFpRemovalStatusLabel[removal.status][locale === 'ar' ? 'ar' : 'en'];
