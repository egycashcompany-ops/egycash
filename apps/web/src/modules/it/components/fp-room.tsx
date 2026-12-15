// IT › Fingerprint machines — the «control room» (2026-12-14: «totally change the design … looks
// separated … filters are not good … tables look so bad, no one could take a decision»).
//
// One dark room for both pages, whatever the app's theme: a deep navy floor with a faint grid, glass
// cards with a lit edge, and colour that only ever means state (green answers, amber needs a look,
// red is down). The network page reads top to bottom as one story — where you are and the way back,
// four numbers you can press to filter, the data-flow drawing, then every machine in ONE table with
// ONE filter bar, sortable, each row saying what you need to decide (is it up, how full is it, when did
// it last sync, is its clock right) with the fix in the row.
import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { type ItFpMachineDto, type Locale } from '@ecms/contracts';
import { cn } from '../../../shared/lib/cn';
import { formatNumber } from '../../../shared/lib/format';
import { SearchIcon } from '../../../shared/ui/icons';

const ArrowLeftIcon = (): JSX.Element => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 12H5" />
    <path d="M11 6l-6 6 6 6" />
  </svg>
);
import { machineState, stateLight, type MachineLight } from './terminal3d/machine-light';
import { CountUp, fpMachinePath, memoryPct, serverUtc, since } from './fp-board';
import { CLOCK_WARN_SECONDS, clockText } from './fp-schedule';
import { Icon3D, type Glyph, type Tone } from './fp-icons3d';
import { PropImg, usePropArt } from './fp-props';
import { Led, SyncButton, stopState, type Lane } from './fp-signal';

type T = (key: string, params?: Record<string, string | number>) => string;

// ── The look ─────────────────────────────────────────────────────────────────────────────────────

const CSS = `
.fpx-floor{position:relative;isolation:isolate;border-radius:1.25rem;padding:clamp(.75rem,1.6vw,1.5rem);border:1px solid var(--l);background:var(--fp-bg)}
.fpx-floor::before{content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;pointer-events:none;opacity:.5;
  background-image:linear-gradient(var(--l) 1px,transparent 1px),linear-gradient(90deg,var(--l) 1px,transparent 1px);
  background-size:32px 32px;mask-image:radial-gradient(ellipse at 50% 0,#000 30%,transparent 75%)}
.fpx-stack{display:grid;gap:1rem}
.fpx-card{position:relative;border-radius:1rem;border:1px solid var(--l);background:var(--s);box-shadow:var(--fp-lift);min-width:0}
.fpx-card-h{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1rem;padding:.9rem 1.1rem;border-bottom:1px solid var(--l)}
.fpx-h2{font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--i2)}
[dir=rtl] .fpx-h2{letter-spacing:0}
.fpx-top{display:flex;flex-wrap:wrap;align-items:center;gap:1rem 1.25rem}
.fpx-back{display:inline-flex;align-items:center;gap:.5rem;height:2.5rem;padding-block:0;padding-inline:.75rem .95rem;border-radius:999px;border:1px solid var(--l);background:var(--fp-tint);font-size:13.5px;font-weight:600;color:var(--i2);transition:background-color .15s,color .15s,border-color .15s,transform .15s}
.fpx-back:hover{background:var(--fp-tint2);border-color:var(--fp-br-line);color:var(--i)}
.fpx-back:active{transform:translateY(1px)}
.fpx-back svg{width:16px;height:16px}
[dir=rtl] .fpx-back svg{transform:scaleX(-1)}
.fpx-title{font-size:clamp(1.35rem,2.2vw,1.8rem);font-weight:800;letter-spacing:-.02em;line-height:1.15;color:var(--i)}
.fpx-sub{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .75rem;margin-top:.3rem;font-size:13px;color:var(--i3)}
.fpx-pill{display:inline-flex;align-items:center;gap:.45rem;height:1.65rem;padding:0 .7rem;border-radius:999px;font-size:12px;font-weight:700;border:1px solid}
.fpx-pill[data-s=live]{color:var(--ok);border-color:var(--fp-ok-line);background:var(--fp-ok-soft)}
.fpx-pill[data-s=busy]{color:var(--wa);border-color:var(--fp-warn-line);background:var(--fp-warn-soft)}
.fpx-pill[data-s=down]{color:var(--bad);border-color:var(--fp-bad-line);background:var(--fp-bad-soft)}
.fpx-pill[data-s=idle]{color:var(--i2);border-color:var(--fp-line2);background:var(--fp-tint2)}
.fpx-kpis{display:grid;gap:.75rem;grid-template-columns:repeat(auto-fit,minmax(min(15rem,100%),1fr))}
.fpx-kpi{display:flex;align-items:center;gap:.9rem;padding:.9rem 1rem;text-align:start;transition:transform .2s cubic-bezier(.2,.7,.3,1),border-color .2s,box-shadow .2s}
button.fpx-kpi:hover{transform:translateY(-2px);border-color:var(--fp-br-line)}
.fpx-kpi[aria-pressed=true]{border-color:var(--fp-br);box-shadow:0 0 0 1px var(--fp-br)}
.fpx-kpi svg.i3d{flex:none;transition:transform .25s cubic-bezier(.2,.7,.3,1)}
button.fpx-kpi:hover svg.i3d{transform:translateY(-3px) rotate(-3deg)}
.fpx-num{font:700 1.75rem/1 var(--mono);font-variant-numeric:tabular-nums;letter-spacing:-.03em;color:var(--i)}
.fpx-num small{font-size:.95rem;font-weight:600;color:var(--i3)}
.fpx-kl{font-size:12px;font-weight:600;color:var(--i2)}
.fpx-kh{margin-top:.25rem;font-size:11.5px;color:var(--i3)}
.fpx-filters{position:sticky;top:0;z-index:20;display:flex;flex-wrap:wrap;align-items:center;gap:.6rem .75rem;padding:.75rem 1.1rem;border-bottom:1px solid var(--l);background:color-mix(in srgb,var(--s) 88%,transparent);backdrop-filter:blur(10px);border-radius:1rem 1rem 0 0}
.fpx-search{position:relative;flex:1 1 16rem;max-width:22rem}
.fpx-search svg{position:absolute;inset-inline-start:.75rem;top:50%;width:16px;height:16px;transform:translateY(-50%);color:var(--i3);pointer-events:none}
.fpx-search input{width:100%;height:2.35rem;border-radius:.65rem;border:1px solid var(--l);background:var(--s);padding-inline:2.3rem .8rem;font-size:13.5px;color:var(--i)}
.fpx-search input::placeholder{color:var(--i3)}
.fpx-search input:focus{outline:none;border-color:var(--fp-br);box-shadow:0 0 0 3px color-mix(in srgb,var(--fp-br) 25%,transparent)}
.fpx-chips{display:flex;flex-wrap:wrap;gap:.35rem}
.fpx-chip{display:inline-flex;align-items:center;gap:.4rem;height:2.1rem;padding:0 .75rem;border-radius:.6rem;border:1px solid var(--l);background:var(--s);font-size:12.5px;font-weight:600;color:var(--i2);white-space:nowrap;transition:background-color .15s,color .15s,border-color .15s}
.fpx-chip:hover{color:var(--i);border-color:var(--fp-br-line)}
.fpx-chip[aria-pressed=true]{background:var(--fp-br-soft);border-color:var(--fp-br-line);color:var(--fp-br-ink)}
.fpx-chip .n{font:600 11px/1 var(--mono);padding:.2rem .35rem;border-radius:.35rem;background:var(--fp-tint2);color:var(--i2)}
.fpx-chip[aria-pressed=true] .n{color:inherit}
.fpx-sep{width:1px;height:1.6rem;background:var(--l)}
.fpx-select{height:2.1rem;border-radius:.6rem;border:1px solid var(--l);background-color:var(--s);padding-block:0;padding-inline:.75rem 2rem;font-size:12.5px;font-weight:600;color:var(--i)}
.fpx-count{margin-inline-start:auto;font-size:12.5px;color:var(--i3)}
.fpx-link{font-size:12.5px;font-weight:600;color:var(--fp-br-ink)}
.fpx-link:hover{text-decoration:underline}
.fpx-table{width:100%;overflow-x:auto;scrollbar-width:thin}
.fpx-grid{--cols:minmax(15rem,2.3fr) 7.5rem 6.5rem minmax(9.5rem,1.3fr) minmax(9.5rem,1.3fr) 7rem 7rem 7.25rem;min-width:66rem}
.fpx-hrow,.fpx-row{display:grid;grid-template-columns:var(--cols);align-items:center;gap:0 1rem;padding:0 1.1rem}
.fpx-hrow{height:2.4rem;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--i3);border-bottom:1px solid var(--l)}
[dir=rtl] .fpx-hrow{letter-spacing:0}
.fpx-group{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .9rem;padding:.7rem 1.1rem;background:var(--s2);border-bottom:1px solid var(--l);border-top:1px solid var(--l);scroll-margin-top:4.5rem}
.fpx-group:first-of-type{border-top:0}
.fpx-group h3{font-size:14.5px;font-weight:700;color:var(--i)}
.fpx-row{position:relative;min-height:4.25rem;border-bottom:1px solid var(--l);transition:background-color .15s}
.fpx-row:hover{background:var(--fp-tint)}
.fpx-row[data-found=true]{background:var(--fp-br-soft)}
.fpx-m{display:flex;align-items:center;gap:.8rem;min-width:0}
.fpx-thumb{position:relative;flex:none;display:grid;place-items:center;width:2.6rem;height:3.1rem;border-radius:.6rem;background:var(--s2);border:1px solid var(--l)}
.fpx-thumb img{width:100%;height:100%;object-fit:contain;padding:2px}
.fpx-row[data-s=down] .fpx-thumb img,.fpx-row[data-s=idle] .fpx-thumb img{filter:grayscale(1);opacity:.5}
.fpx-name{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:700;color:var(--i)}
a.fpx-name:hover{color:var(--fp-br-ink);text-decoration:underline}
.fpx-meta{font-weight:500;font-size:12px;line-height:1.4;font-variant-numeric:tabular-nums;color:var(--i3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fpx-bar{position:relative;height:7px;border-radius:999px;background:var(--fp-track);overflow:hidden}
.fpx-bar>span{position:absolute;inset-block:0;inset-inline-start:0;border-radius:inherit;background:var(--fp-br);transition:width .9s cubic-bezier(.16,1,.3,1)}
.fpx-bar[data-s=busy]>span{background:var(--fp-warn-fill)}
.fpx-bar[data-s=down]>span{background:var(--fp-bad-fill)}
.fpx-fig{display:flex;align-items:baseline;justify-content:space-between;gap:.5rem;margin-bottom:.35rem;font-weight:600;font-size:12px;line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--i2)}
.fpx-row .fpx-num{font-family:inherit;font-size:1.05rem;letter-spacing:0}
.fpx-fig b{font-size:13px;color:var(--i)}
.fpx-fig b[data-s=busy]{color:var(--wa)}.fpx-fig b[data-s=down]{color:var(--bad)}
.fpx-acts{display:flex;align-items:center;justify-content:flex-end;gap:.35rem}
.fpx-ib{display:grid;place-items:center;width:2.1rem;height:2.1rem;border-radius:.55rem;border:1px solid var(--l);background:var(--s);color:var(--i2);transition:background-color .15s,color .15s,border-color .15s}
.fpx-ib:hover{background:var(--fp-tint2);border-color:var(--fp-br-line);color:var(--i)}
.fpx-ib svg{width:16px;height:16px}
[dir=rtl] .fpx-ib.flip svg{transform:scaleX(-1)}
.fpx-empty{display:grid;place-items:center;gap:.75rem;padding:3.5rem 1rem;text-align:center;color:var(--i2)}
.fpx-cols3{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(20rem,100%),1fr))}
.fpx-in{padding:1rem 1.1rem}
.fpx .fps-cells,.fpx .fps-cells>*{background:transparent}
.fpx .fps-log>li+li,.fpx .fps-sec+.fps-sec{border-color:var(--l)}
.fpx .fps-stage{background:var(--fp-stage)}
.fpx .fps-tabs{padding:.5rem 1.1rem 0}
.fpx .fps-tab[aria-selected=true]::after{height:3px;border-radius:3px}
.fpx-tbl{width:100%;font-size:13.5px;border-collapse:separate;border-spacing:0}
.fpx-tbl thead th{position:sticky;top:0;z-index:2;height:2.5rem;padding:0 1rem;text-align:start;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--i3);background:var(--s2);border-bottom:1px solid var(--l)}
[dir=rtl] .fpx-tbl thead th{letter-spacing:0}
.fpx-tbl thead th.end,.fpx-tbl td.end{text-align:end}
.fpx-tbl tbody td{height:3.1rem;padding:0 1rem;border-bottom:1px solid var(--l);color:var(--i2)}
.fpx-tbl td b{color:var(--i)}
.fpx-tbl tbody tr{transition:background-color .15s,opacity .3s}
.fpx-tbl tbody tr:hover td{background:var(--fp-tint2)}
.fpx-tbl tbody tr:nth-child(even) td{background-color:var(--fp-tint)}
.fpx-tbl tbody tr[data-leaving=true]{opacity:.45}
.fpx-tbl tbody tr[data-leaving=true] td{text-decoration:line-through;text-decoration-color:var(--bad)}
.fpx-tblwrap{border:1px solid var(--l);border-radius:.85rem;overflow:auto;scrollbar-width:thin;background:var(--s)}
.fpx-av{display:grid;place-items:center;flex:none;width:2rem;height:2rem;border-radius:.6rem;font-size:12.5px;font-weight:700;color:var(--i2);background:var(--fp-tint2)}
.fpx-av[data-admin=true]{color:var(--s);background:var(--i2)}
.fpx-av[data-none=true]{color:var(--i3);background:var(--fp-tint)}
.fpx-tag{display:inline-flex;align-items:center;gap:.35rem;height:1.5rem;padding:0 .55rem;border-radius:.45rem;font-size:11.5px;font-weight:700}
/* What a person or a scan IS, not how it is doing: told apart by weight, never by colour. */
.fpx-tag[data-k=admin]{color:var(--i);background:var(--fp-tint2);border:1px solid var(--fp-line2)}
.fpx-tag[data-k=user]{color:var(--i2);background:transparent;border:1px solid var(--l)}
.fpx-tag[data-k=in]{color:var(--i);background:var(--fp-tint2);border:1px solid var(--fp-line2)}
.fpx-tag[data-k=out]{color:var(--i2);background:transparent;border:1px solid var(--fp-line2)}
.fpx-tag[data-k=other]{color:var(--i3);background:transparent;border:1px dashed var(--fp-line2)}
.fpx-pager{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem;margin-top:.75rem;font-size:12.5px;color:var(--i3)}
.fpx-hours{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));align-items:end;gap:3px;height:4.5rem}
.fpx-hours>span{position:relative;border-radius:3px 3px 1px 1px;background:var(--fp-br);min-height:2px}
.fpx-hours>span[data-zero=true]{background:var(--fp-track)}
.fpx-hours-x{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));margin-top:.3rem;font:500 10px/1 var(--mono);color:var(--i3);text-align:center}
@media (max-width:767px){.fpx-filters{position:static}}
@media (prefers-reduced-motion:reduce){.fpx-kpi,.fpx-kpi svg.i3d,.fpx-bar>span,.fpx-back{transition:none}button.fpx-kpi:hover,button.fpx-kpi:hover svg.i3d{transform:none}}
`;

export const RoomStyles = (): JSX.Element => <style>{CSS}</style>;

// ── The way back ────────────────────────────────────────────────────────────────────────────────

/**
 * «make a backward button for back from these pages»: the previous page when we came from inside the
 * app, else `fallback` (a link opened straight from a bookmark has nowhere to go back to).
 */
export const BackButton = ({ fallback, label }: { fallback: string; label: string }): JSX.Element => {
  const navigate = useNavigate();
  const canGoBack = typeof window !== 'undefined' && (window.history.state as { idx?: number } | null)?.idx !== undefined && ((window.history.state as { idx: number }).idx ?? 0) > 0;
  return (
    <a
      href={fallback}
      className="fpx-back"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        if (canGoBack) navigate(-1);
        else navigate(fallback);
      }}
    >
      <ArrowLeftIcon />
      {label}
    </a>
  );
};

// ── The four numbers ────────────────────────────────────────────────────────────────────────────

export interface Kpi {
  id: string;
  glyph: Glyph;
  tone: Tone;
  label: string;
  value: number;
  of?: number;
  hint: string;
  /** Pressing it filters the table; pressed again, it lets go. */
  pressed?: boolean;
  onPress?: () => void;
}

export const KpiStrip = ({ items, locale }: { items: Kpi[]; locale: Locale }): JSX.Element => {
  const fmt = (n: number) => formatNumber(n, locale);
  return (
    <div className="fpx-kpis">
      {items.map((k) => {
        const body = (
          <>
            <Icon3D glyph={k.glyph} tone={k.tone} size={54} className="i3d" />
            <span className="min-w-0">
              <span className="fpx-kl block">{k.label}</span>
              <span className="fpx-num mt-1.5 block" dir="ltr" style={{ textAlign: 'start' }}>
                <CountUp value={k.value} format={fmt} />
                {k.of !== undefined && <small>/{fmt(k.of)}</small>}
              </span>
              <span className="fpx-kh block truncate">{k.hint}</span>
            </span>
          </>
        );
        return k.onPress ? (
          <button key={k.id} type="button" className="fpx-card fpx-kpi" aria-pressed={k.pressed === true} onClick={k.onPress}>
            {body}
          </button>
        ) : (
          <div key={k.id} className="fpx-card fpx-kpi">
            {body}
          </div>
        );
      })}
    </div>
  );
};

// ── The filter bar ──────────────────────────────────────────────────────────────────────────────

export type StatusFilter = 'all' | 'online' | 'offline';
export type SortKey = 'branch' | 'memory' | 'people' | 'sync' | 'name';
export const SORTS: SortKey[] = ['branch', 'memory', 'people', 'sync', 'name'];

export interface Filters {
  q: string;
  branch: string;
  status: StatusFilter;
  attention: boolean;
  full: boolean;
  sort: SortKey;
}

export const FilterBar = ({
  f,
  set,
  lanes,
  counts,
  shown,
  total,
  onClear,
  t,
  locale,
}: {
  f: Filters;
  set: (patch: Partial<Filters>) => void;
  lanes: Lane[];
  counts: { all: number; online: number; offline: number; attention: number; full: number };
  shown: number;
  total: number;
  onClear: () => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const fmt = (n: number) => formatNumber(n, locale);
  const dirty = f.q !== '' || f.branch !== '' || f.status !== 'all' || f.attention || f.full;
  return (
    <div className="fpx-filters" role="search">
      <label className="fpx-search">
        <SearchIcon />
        <input type="search" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder={t('it.fp.x.filter.search')} aria-label={t('it.fp.x.filter.search')} />
      </label>
      <div className="fpx-chips" role="group" aria-label={t('it.fp.x.filter.branch')}>
        <button type="button" className="fpx-chip" aria-pressed={f.branch === ''} onClick={() => set({ branch: '' })}>
          {t('it.fp.filter.allBranches')}
        </button>
        {lanes.map((l) => {
          const alive = l.servers.some((s) => s.online);
          return (
            <button key={l.key} type="button" className="fpx-chip" aria-pressed={f.branch === l.key} onClick={() => set({ branch: f.branch === l.key ? '' : l.key })}>
              <Led s={alive ? 'live' : 'down'} />
              {l.label}
              <span className="n">{fmt(l.machines.length)}</span>
            </button>
          );
        })}
      </div>
      <span className="fpx-sep" aria-hidden />
      <div className="fpx-chips" role="group" aria-label={t('it.fp.x.filter.status')}>
        {(['all', 'online', 'offline'] as const).map((s) => (
          <button key={s} type="button" className="fpx-chip" aria-pressed={f.status === s} onClick={() => set({ status: s })}>
            {s !== 'all' && <Led s={s === 'online' ? 'live' : 'down'} />}
            {t(`it.fp.filter.${s}`)}
            <span className="n">{fmt(counts[s])}</span>
          </button>
        ))}
      </div>
      <div className="fpx-chips">
        <button type="button" className="fpx-chip" aria-pressed={f.attention} onClick={() => set({ attention: !f.attention })}>
          {t('it.fp.x.filter.attention')}
          <span className="n">{fmt(counts.attention)}</span>
        </button>
        <button type="button" className="fpx-chip" aria-pressed={f.full} onClick={() => set({ full: !f.full })}>
          {t('it.fp.x.filter.full')}
          <span className="n">{fmt(counts.full)}</span>
        </button>
      </div>
      <label className="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: 'var(--i3)' }}>
        {t('it.fp.x.sort')}
        <select className="fpx-select" value={f.sort} onChange={(e) => set({ sort: e.target.value as SortKey })}>
          {SORTS.map((s) => (
            <option key={s} value={s}>
              {t(`it.fp.x.sort.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <span className="fpx-count" role="status">
        {t('it.fp.x.filter.shown', { shown: fmt(shown), total: fmt(total) })}
        {dirty && (
          <>
            {' · '}
            <button type="button" className="fpx-link" onClick={onClear}>
              {t('it.fp.x.filter.clear')}
            </button>
          </>
        )}
      </span>
    </div>
  );
};

// ── The machines, one table ─────────────────────────────────────────────────────────────────────

const pct = (used: number, cap: number) => (cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0);
const level = (p: number): 'live' | 'busy' | 'down' => (p >= 90 ? 'down' : p >= 75 ? 'busy' : 'live');

/** The fuller of a machine's people and fingerprint memory — what runs out first. */
export const printsPct = (m: ItFpMachineDto): number | null =>
  m.capacity ? Math.max(pct(m.capacity.users, m.capacity.usersCap), pct(m.capacity.fingers, m.capacity.fingersCap)) : null;

const Meter = ({ used, cap, locale, label }: { used: number; cap: number; locale: Locale; label: string }): JSX.Element => {
  const p = pct(used, cap);
  const s = level(p);
  return (
    <div role="img" aria-label={`${label}: ${formatNumber(p, locale)}%`}>
      <div className="fpx-fig" dir="ltr">
        <b data-s={s}>{formatNumber(p, locale)}%</b>
        <span>
          {formatNumber(used, locale)}/{formatNumber(cap, locale)}
        </span>
      </div>
      <div className="fpx-bar" data-s={s}>
        <span style={{ width: `${String(p)}%` }} />
      </div>
    </div>
  );
};

const statusWord = (m: ItFpMachineDto, why: string | null, t: T): string => {
  const st = machineState(m);
  if (!st.online) return st.reason === 'off' ? t('it.fp.state.off') : why ?? t('it.fp.state.offline');
  return m.busy > 0 ? t('it.fp.state.busy') : t('it.fp.state.online');
};

export const MachineTable = ({
  groups,
  flat,
  thumbs,
  found,
  why,
  now,
  canOperate,
  pressing,
  onSync,
  onPeek,
  t,
  locale,
}: {
  /** By branch (the default sort): a header row per branch. */
  groups: { lane: Lane; machines: ItFpMachineDto[] }[] | null;
  /** Any other sort: one list across branches. */
  flat: ItFpMachineDto[] | null;
  thumbs: Record<MachineLight, string>;
  found: Set<string> | null;
  why: (m: ItFpMachineDto) => string | null;
  now: number;
  canOperate: boolean;
  pressing: (key: string) => boolean;
  onSync: (m: ItFpMachineDto) => void;
  onPeek: (m: ItFpMachineDto) => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const fmt = (n: number) => formatNumber(n, locale);
  const row = (m: ItFpMachineDto, showBranch: boolean) => {
    const light = stateLight(m);
    const s = stopState(light);
    const st = machineState(m);
    const synced = serverUtc(m.lastSync?.at);
    const syncFailed = m.lastSync?.status === 'failed';
    const clockOff = m.clock !== null && Math.abs(m.clock.driftSeconds) >= CLOCK_WARN_SECONDS;
    const branch = m.branch.name === null ? m.serverName : m.branch.name[locale] || m.branch.name.en;
    return (
      <div key={m.key} className="fpx-row" data-s={s} data-found={found?.has(m.key) ? 'true' : undefined} role="row">
        <div className="fpx-m" role="cell">
          <span className="fpx-thumb">
            <img src={thumbs[light]} alt="" draggable={false} decoding="async" />
          </span>
          <span className="min-w-0">
            <Link to={fpMachinePath(m.key)} className="fpx-name">
              {m.name}
            </Link>
            <span className="fpx-meta block">
              <bdi>{m.ip}</bdi>
              {m.model && (
                <>
                  {' · '}
                  <bdi>{m.model}</bdi>
                </>
              )}
              {showBranch && (
                <>
                  {' · '}
                  <bdi>{branch}</bdi>
                </>
              )}
            </span>
          </span>
        </div>
        <div role="cell" className="min-w-0">
          <span className="fpx-pill max-w-full" data-s={s} title={statusWord(m, why(m), t)}>
            <Led s={s} ping={s === 'live'} />
            <span className="truncate">{st.online ? statusWord(m, null, t) : t(st.reason === 'off' ? 'it.fp.state.off' : 'it.fp.state.offline')}</span>
          </span>
          {m.role === 'enroll' && <span className="fpx-meta mt-1 block">{t('it.fp.role.enroll')}</span>}
        </div>
        <div role="cell">
          <span className="fpx-num block text-[1.05rem]">{fmt(m.people)}</span>
          <span className="fpx-meta block">{t('it.fp.x.admins', { n: fmt(m.admins.length) })}</span>
        </div>
        <div role="cell">
          {m.capacity ? (
            <Meter
              used={Math.max(m.capacity.fingers, 0)}
              cap={m.capacity.fingersCap}
              locale={locale}
              label={t('it.fp.x.col.memory')}
            />
          ) : (
            <span className="fpx-meta">{t('it.fp.x.noMemory')}</span>
          )}
        </div>
        <div role="cell">
          {m.capacity ? <Meter used={m.capacity.records} cap={m.capacity.recordsCap} locale={locale} label={t('it.fp.x.col.records')} /> : <span className="fpx-meta">—</span>}
        </div>
        <div role="cell" className="min-w-0">
          <span className={cn('block truncate text-[13px] font-semibold', syncFailed ? 'fps-bad' : 'text-slate-900 dark:text-white')}>
            {synced ? since(synced, now, t, locale) : t('it.fp.m.vitals.never')}
          </span>
          <span className={cn('fpx-meta block', syncFailed && 'fps-bad')}>{m.lastSync ? t(`it.fp.sync.${m.lastSync.status}`) : '—'}</span>
        </div>
        <div role="cell" className="min-w-0">
          <span className={cn('block truncate text-[13px] font-semibold', clockOff ? 'fps-wa' : m.clock ? 'fps-dim' : 'fps-faint')}>{clockText(m.clock, t, locale)}</span>
        </div>
        <div role="cell" className="fpx-acts">
          {canOperate && m.role !== 'enroll' && (
            <SyncButton m={m} small pressing={pressing(`sync:${m.key}`)} disabled={!st.online} onSync={() => onSync(m)}>
              <span className="sr-only">{`${t('it.fp.syncNow')}: ${m.name}`}</span>
            </SyncButton>
          )}
          <button type="button" className="fpx-ib" onClick={() => onPeek(m)} aria-label={`${t('it.fp.openMachine')}: ${m.name}`} title={t('it.fp.openMachine')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
          <Link to={fpMachinePath(m.key)} className="fpx-ib flip" aria-label={`${t('it.fp.x.open')}: ${m.name}`} title={t('it.fp.x.open')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M9 6l6 6-6 6" />
            </svg>
          </Link>
        </div>
      </div>
    );
  };

  const head = (
    <div className="fpx-hrow" role="row">
      {(['machine', 'status', 'people', 'memory', 'records', 'sync', 'clock'] as const).map((c) => (
        <span key={c} role="columnheader">
          {t(`it.fp.x.col.${c}`)}
        </span>
      ))}
      <span role="columnheader" className="sr-only">
        {t('it.fp.m.col.actions')}
      </span>
    </div>
  );

  return (
    <div className="fpx-table">
      <div className="fpx-grid" role="table" aria-label={t('it.fp.x.machinesTitle')}>
        {head}
        {groups
          ? groups.map(({ lane, machines }) => <LaneRows key={lane.key} lane={lane} now={now} t={t} locale={locale} rows={machines.map((m) => row(m, false))} />)
          : (flat ?? []).map((m) => row(m, true))}
      </div>
    </div>
  );
};

const LanePic = ({ alive }: { alive: boolean }): JSX.Element => {
  const { art } = usePropArt();
  return <PropImg art={art} name={alive ? 'building' : 'buildingDark'} size={34} />;
};

/** One branch's header row (its light, name, when it last reported) and its machines under it. */
const LaneRows = ({ lane, rows, now, t, locale }: { lane: Lane; rows: ReactNode[]; now: number; t: T; locale: Locale }): JSX.Element => {
  const alive = lane.servers.some((s) => s.online);
  const report = lane.servers.reduce((a, s) => (s.lastReportAt > a ? s.lastReportAt : a), '');
  const ago = since(report, now, t, locale) ?? '';
  const live = lane.machines.filter((m) => machineState(m).online).length;
  return (
    <div role="rowgroup">
      <div className="fpx-group" id={`fps-lane-${lane.key.replace(/[^A-Za-z0-9_-]/g, '_')}`} tabIndex={-1} role="row">
        <LanePic alive={alive} />
        <h3 role="rowheader">{lane.label}</h3>
        <span className="fpx-pill" data-s={alive ? 'live' : 'down'}>
          {alive ? t('it.fp.net.reported', { ago }) : t('it.fp.net.silent', { ago })}
        </span>
        <span className="fpx-meta">{t('it.fp.flow.machines', { live: formatNumber(live, locale), total: formatNumber(lane.machines.length, locale) })}</span>
      </div>
      {rows.length ? rows : <p className="fpx-meta px-5 py-3">{t('it.fp.board.noMachines')}</p>}
    </div>
  );
};

/** Sorting the machines for the table (`branch` keeps the branch groups). */
export const useSorted = (machines: ItFpMachineDto[], sort: SortKey): ItFpMachineDto[] =>
  useMemo(() => {
    const list = [...machines];
    const syncAt = (m: ItFpMachineDto) => serverUtc(m.lastSync?.at) ?? '';
    if (sort === 'memory') list.sort((a, b) => (memoryPct(b) ?? -1) - (memoryPct(a) ?? -1));
    else if (sort === 'people') list.sort((a, b) => b.people - a.people);
    else if (sort === 'sync') list.sort((a, b) => syncAt(a).localeCompare(syncAt(b)));
    else list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [machines, sort]);
