// Small pieces shared by IT › Fingerprint machines and each machine's own page. They use the ECMS
// palette as every other screen does (slate surfaces, the brand colour for the main action, the
// theme's light and dark), so these pages sit in the system rather than apart from it.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type SVGProps } from 'react';
import { createPortal } from 'react-dom';
import { type ItFpMachineDto } from '@ecms/contracts';
import { cn } from '../../../shared/lib/cn';
import { StatusBadge, type Tone } from '../../../shared/ui/Badge';
import { AlertIcon } from '../../../shared/ui/icons';
import { machineState, type OfflineReason } from './terminal3d/machine-light';

/**
 * The little motion these pages keep: the menu fading in, and a finger lighting up when picked.
 * Sections no longer slide in one by one — no other ECMS screen does that, and it was one of the
 * things that made these two pages feel like a different product. Nothing moves for reduced motion.
 */
export const FP_CSS = `
.fp-fade { animation: fp-fade .15s ease-out both; }
.fp-finger { cursor: pointer; outline: none; }
.fp-finger rect.fp-shape { transition: fill .15s ease-out; }
.fp-finger:focus-visible rect.fp-shape { stroke: rgb(var(--brand-500)); stroke-width: 3; }
@keyframes fp-fade { from { opacity: 0 } to { opacity: 1 } }
@media (prefers-reduced-motion: reduce) {
  .fp-fade { animation: none; }
  .fp-finger rect.fp-shape { transition: none; }
}
`;

export const FpStyles = (): JSX.Element => <style>{FP_CSS}</style>;

/** Two arrows chasing each other: «sync», not «reset». */
export const SyncIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>
    <path d="M21 12a9 9 0 0 0-15.5-6.2L3 8.3" />
    <path d="M3 3v5.3h5.3" />
    <path d="M3 12a9 9 0 0 0 15.5 6.2L21 15.7" />
    <path d="M21 21v-5.3h-5.3" />
  </svg>
);

const REASON_TONE: Record<OfflineReason, Tone> = { server: 'danger', unreachable: 'danger', off: 'neutral' };

/** «Online» / «Offline», and why. */
export const ConnectionBadge = ({ m, t }: { m: ItFpMachineDto; t: (k: string) => string }): JSX.Element => {
  const s = machineState(m);
  if (s.online) return <StatusBadge tone={m.busy > 0 ? 'warning' : 'success'} label={t(m.busy > 0 ? 'it.fp.state.busy' : 'it.fp.state.online')} />;
  return <StatusBadge tone={REASON_TONE[s.reason]} label={t(s.reason === 'off' ? 'it.fp.state.off' : 'it.fp.state.offline')} />;
};

/** The ids that tie a tab to its panel, so a screen reader announces which tab a panel belongs to. */
export const tabId = (base: string, id: string): string => `${base}-tab-${id}`;
export const panelId = (base: string, id: string): string => `${base}-panel-${id}`;

/**
 * ECMS's underline tabs (the same look as Software and Help desk), with the keyboard a tab list is
 * expected to have: one Tab stop for the whole row, the arrow keys move between tabs (mirrored in
 * Arabic), Home and End jump to the ends. Pair the panel with `panelId` / `tabId`.
 */
export const FpTabs = <T extends string>({
  value,
  onChange,
  items,
  label,
  idBase,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { id: T; label: string; count?: string }[];
  label: string;
  idBase: string;
}): JSX.Element => {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((x) => x.id === value);
    const rtl = document.documentElement.dir === 'rtl';
    const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : step !== 0 ? (i + step + items.length) % items.length : -1;
    const next = items[to];
    if (to < 0 || next === undefined) return;
    e.preventDefault();
    onChange(next.id);
    document.getElementById(tabId(idBase, next.id))?.focus();
  };
  return (
    <div
      className="flex gap-1 overflow-x-auto border-b border-slate-200 [scrollbar-width:none] dark:border-slate-800 [&::-webkit-scrollbar]:hidden"
      role="tablist"
      aria-label={label}
      onKeyDown={onKey}
    >
      {items.map((x) => {
        const on = x.id === value;
        return (
          <button
            key={x.id}
            id={tabId(idBase, x.id)}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panelId(idBase, x.id)}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(x.id)}
            className={cn(
              '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500',
              on
                ? 'border-brand-600 font-semibold text-brand-700 dark:border-brand-400 dark:text-brand-300'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200',
            )}
          >
            {x.label}
            {x.count !== undefined && <span className="ms-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-normal tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">{x.count}</span>}
          </button>
        );
      })}
    </div>
  );
};

/**
 * One choice out of two or three, shown side by side: «All / Online / Offline», «New person / Already
 * on the machine». The SAME control on both pages, so a choice looks like a choice everywhere; the
 * picked one is drawn the way ECMS marks an applied view (white face, brand text).
 */
export const Segmented = <T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { id: T; label: ReactNode }[];
  label: string;
}): JSX.Element => (
  <div role="group" aria-label={label} className="inline-flex max-w-full rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/60">
    {items.map((x) => {
      const on = x.id === value;
      return (
        <button
          key={x.id}
          type="button"
          aria-pressed={on}
          onClick={() => onChange(x.id)}
          className={cn(
            'inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-md px-3 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500',
            on
              ? 'bg-white font-semibold text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300'
              : 'font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
          )}
        >
          {x.label}
        </button>
      );
    })}
  </div>
);

/** A line that needs the reader's eye: why a machine is offline, why its last sync failed. */
export const Notice = ({ tone, children }: { tone: 'danger' | 'warning'; children: ReactNode }): JSX.Element => (
  <div
    role="status"
    className={cn(
      'flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm',
      tone === 'danger'
        ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
        : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200',
    )}
  >
    <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
    <div className="min-w-0">{children}</div>
  </div>
);

export const Meter = ({ label, used, cap, format }: { label: string; used: number; cap: number; format: (n: number) => string }): JSX.Element => {
  const pct = cap > 0 ? Math.min(100, (used / cap) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
        <span>{label}</span>
        <span className="font-figures tabular-nums text-slate-700 dark:text-slate-200">
          {format(used)} / {cap > 0 ? format(cap) : '—'}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={cn('h-full rounded-full', pct > 90 ? 'bg-red-500' : pct > 75 ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

/** A label over a value, as a definition-list row. */
export const Fact = ({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }): JSX.Element => (
  <div className="flex items-baseline justify-between gap-4 py-2">
    <dt className="shrink-0 text-sm text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className={cn('min-w-0 truncate text-end text-sm text-slate-800 dark:text-slate-100', mono && 'font-figures')}>{value}</dd>
  </div>
);

export const Initial = ({ name, admin = false }: { name: string | null; admin?: boolean }): JSX.Element => (
  <span
    aria-hidden
    className={cn(
      'grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-semibold',
      admin ? 'bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    )}
  >
    {(name ?? '?').trim().charAt(0).toUpperCase() || '?'}
  </span>
);

// ── The hands: pick the finger to register ──────────────────────────────────────────────────────
//
// Drawn as real hands seen from the back, as they would rest on the desk: the left hand with its
// thumb on the right, the right hand with its thumb on the left. Proportions follow an adult hand
// (middle finger longest, the little finger reaching the ring finger's last joint, the thumb set
// low on the side of the palm), so a finger is found by where it is, not by reading a label.
// ZKTeco numbers the fingers 0–4 left little → left thumb, 5–9 right thumb → right little.

type FingerKind = 'thumb' | 'index' | 'middle' | 'ring' | 'little';
/** The right hand, thumb on the left (x = centre of the finger's base, y = its knuckle). */
const RIGHT_HAND: { kind: FingerKind; x: number; y: number; w: number; len: number; angle: number }[] = [
  { kind: 'thumb', x: 84, y: 214, w: 34, len: 94, angle: -44 },
  { kind: 'index', x: 106, y: 150, w: 30, len: 112, angle: -5 },
  { kind: 'middle', x: 137, y: 144, w: 31, len: 128, angle: 0 },
  { kind: 'ring', x: 168, y: 150, w: 29, len: 116, angle: 5 },
  { kind: 'little', x: 195, y: 168, w: 25, len: 88, angle: 11 },
];
const FINGER_ID: Record<'left' | 'right', Record<FingerKind, number>> = {
  left: { little: 0, ring: 1, middle: 2, index: 3, thumb: 4 },
  right: { thumb: 5, index: 6, middle: 7, ring: 8, little: 9 },
};
const PALM = 'M90 178 C90 154 102 143 120 141 L188 143 C206 145 216 159 214 181 L210 252 C208 280 190 300 166 304 L132 304 C108 300 92 282 90 256 Z';
const WIDTH = 236;

const Hand = ({
  side,
  selected,
  done,
  onSelect,
  label,
  fingerName,
}: {
  side: 'left' | 'right';
  selected: number | null;
  done: number[];
  onSelect: (f: number) => void;
  label: string;
  fingerName: (f: number) => string;
}): JSX.Element => (
  <figure className="flex w-full max-w-[240px] flex-col items-center">
    <svg viewBox={`0 0 ${WIDTH} 330`} className="w-full" role="group" aria-label={label}>
      <g transform={side === 'left' ? `translate(${WIDTH} 0) scale(-1 1)` : undefined}>
        {RIGHT_HAND.map((f) => {
          const id = FINGER_ID[side][f.kind];
          const on = selected === id;
          const isDone = done.includes(id);
          const key = (e: KeyboardEvent<SVGGElement>) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(id);
            }
          };
          const top = f.y - f.len;
          return (
            <g
              key={f.kind}
              className="fp-finger group"
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={`${fingerName(id)}${isDone ? ' ✓' : ''}`}
              onClick={() => onSelect(id)}
              onKeyDown={key}
              transform={`rotate(${f.angle} ${f.x} ${f.y})`}
            >
              <title>{fingerName(id)}</title>
              <rect
                className={cn(
                  'fp-shape stroke-slate-300 dark:stroke-slate-600',
                  on ? 'fill-brand-600' : isDone ? 'fill-emerald-500' : 'fill-slate-200 group-hover:fill-brand-200 dark:fill-slate-700 dark:group-hover:fill-brand-800',
                )}
                x={f.x - f.w / 2}
                y={top}
                width={f.w}
                height={f.len + 34}
                rx={f.w / 2}
                strokeWidth={1.5}
              />
              {/* The nail, so it reads as the back of a hand. */}
              <rect
                x={f.x - f.w * 0.3}
                y={top + 6}
                width={f.w * 0.6}
                height={Math.min(22, f.len * 0.2)}
                rx={f.w * 0.28}
                className={on || isDone ? 'fill-white/35' : 'fill-white/70 dark:fill-white/10'}
                pointerEvents="none"
              />
              {/* The joints. */}
              {[0.38, 0.66].map((k) => (
                <path
                  key={k}
                  d={`M${f.x - f.w * 0.28} ${top + f.len * k} q${f.w * 0.28} 3 ${f.w * 0.56} 0`}
                  fill="none"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                  className={on || isDone ? 'stroke-white/40' : 'stroke-slate-400/50 dark:stroke-slate-500/50'}
                  pointerEvents="none"
                />
              ))}
            </g>
          );
        })}
        <path d={PALM} className="fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-600" strokeWidth={1.5} pointerEvents="none" />
        <path d="M122 300 L122 330 L176 330 L176 300 Z" className="fill-slate-100 dark:fill-slate-800" pointerEvents="none" />
        <path d="M122 300 L122 330 M176 300 L176 330" className="stroke-slate-300 dark:stroke-slate-600" strokeWidth={1.5} pointerEvents="none" />
        {/* Knuckle line. */}
        <path d="M108 168 Q150 158 196 172" fill="none" className="stroke-slate-300/80 dark:stroke-slate-600/80" strokeWidth={1.4} strokeLinecap="round" pointerEvents="none" />
      </g>
    </svg>
    <figcaption className="mt-1 text-sm font-medium text-slate-600 dark:text-slate-300">{label}</figcaption>
  </figure>
);

export const HandPicker = ({
  selected,
  onSelect,
  done = [],
  t,
}: {
  selected: number | null;
  onSelect: (f: number) => void;
  done?: number[];
  t: (k: string) => string;
}): JSX.Element => {
  const fingerName = (f: number) => `${t(f < 5 ? 'it.fp.m.enrol.left' : 'it.fp.m.enrol.right')} · ${t(`it.fp.finger.${f}`)}`;
  return (
    <div className="flex flex-wrap items-end justify-center gap-6 sm:gap-12">
      <Hand side="left" selected={selected} done={done} onSelect={onSelect} label={t('it.fp.m.enrol.left')} fingerName={fingerName} />
      <Hand side="right" selected={selected} done={done} onSelect={onSelect} label={t('it.fp.m.enrol.right')} fingerName={fingerName} />
    </div>
  );
};

/** A copy-to-clipboard chip for an address. */
export const CopyText = ({ text, label, doneLabel }: { text: string; label: string; doneLabel: string }): JSX.Element => {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1400);
        });
      }}
      aria-label={`${label}: ${text}`}
      title={label}
      dir="ltr"
      className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-slate-50 px-2 font-figures text-xs text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
    >
      {done ? doneLabel : text}
    </button>
  );
};

// ── A small «more actions» menu ─────────────────────────────────────────────────────────────────

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** A line above this item. */
  separated?: boolean;
}

/**
 * A button that opens a short list of actions. The list is drawn on the page body at the button's
 * place, so a table or a scrolling panel never cuts it off. Escape or a click outside closes it and
 * puts the focus back on the button; the arrow keys move between the items.
 */
export const Menu = ({ label, items, children, className }: { label: string; items: MenuItem[]; children: ReactNode; className?: string }): JSX.Element => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number }>({ top: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const close = (focus = true) => {
    setOpen(false);
    if (focus) btn.current?.focus();
  };
  const toggle = () => {
    const r = btn.current?.getBoundingClientRect();
    if (r) {
      const rtl = document.documentElement.dir === 'rtl';
      const below = window.innerHeight - r.bottom > 260;
      const top = below ? r.bottom + 6 : Math.max(8, r.top - 6 - Math.min(260, items.length * 40 + 12));
      setPos(rtl ? { top, left: r.left } : { top, right: window.innerWidth - r.right });
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const away = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(false);
    };
    const shut = () => close(false);
    document.addEventListener('mousedown', away);
    window.addEventListener('resize', shut);
    window.addEventListener('scroll', shut, true);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('resize', shut);
      window.removeEventListener('scroll', shut, true);
    };
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      all[(i + 1) % all.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      all[(i - 1 + all.length) % all.length]?.focus();
    } else if (e.key === 'Tab') close(false);
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggle}
        className={cn(
          'inline-flex items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-slate-300 dark:hover:bg-slate-800',
          open && 'bg-slate-100 dark:bg-slate-800',
          className,
        )}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={list}
            role="menu"
            aria-label={label}
            onKeyDown={onKey}
            style={{ position: 'fixed', top: pos.top, ...(pos.left !== undefined ? { left: pos.left } : { right: pos.right }) }}
            className="fp-fade z-50 min-w-[200px] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-elevated dark:border-slate-700 dark:bg-slate-900"
          >
            {items.map((it) => (
              <div key={it.label}>
                {it.separated && <div className="my-1 border-t border-slate-100 dark:border-slate-800" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={it.disabled}
                  onClick={() => {
                    close(false);
                    it.onSelect();
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    it.danger
                      ? 'text-red-600 hover:bg-red-50 focus-visible:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50 dark:focus-visible:bg-red-950/50'
                      : 'text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800',
                  )}
                >
                  {it.icon && <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4">{it.icon}</span>}
                  {it.label}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
};
