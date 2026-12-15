// IT › Fingerprint machines — shared logic under the «Signal» pages (fp-signal.tsx): the small hooks
// (reduced motion, «now», «3 s ago»), the count-up number, the branch server heartbeat trace, a
// machine's fullest memory, and the list of what needs attention with the action that fixes each.
import { useEffect, useRef, useState } from 'react';
import { type ItFpMachineDto, type ItFpServerDto, type Locale } from '@ecms/contracts';
import { cn } from '../../../shared/lib/cn';
import { formatNumber, formatPercent } from '../../../shared/lib/format';
import { machineState } from './terminal3d/machine-light';
import { CLOCK_WARN_SECONDS, clockText } from './fp-schedule';

type T = (key: string, params?: Record<string, string | number>) => string;

export const fpMachinePath = (key: string): string => `/it/fingerprint-machines/${encodeURIComponent(key)}`;

// ── Small hooks ────────────────────────────────────────────────────────────────────────────────

export const usePrefersReducedMotion = (): boolean => {
  const [reduce, setReduce] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = (e: MediaQueryListEvent) => setReduce(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduce;
};

/** False while the tab is in the background, so nothing keeps animating where nobody looks. */
const usePageVisible = (): boolean => {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
};

/** «now», refreshed every few seconds, for «reported 3 s ago». */
export const useNow = (ms: number): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

/** How long ago, in words («3 s ago», «5 min ago»). */
/**
 * A branch server's own time stamp («2026-12-01 09:31:02», as its database keeps them: UTC with no zone
 * written) as a real instant. Read as it stands, a browser in Cairo would place it two hours late.
 * Machine clock times (a scan's «punched at») are NOT this: they are the machine's wall clock.
 */
export const serverUtc = (at: string | null | undefined): string | null => {
  if (!at) return null;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(at)) return at;
  const d = new Date(`${at.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export const since = (iso: string | null, now: number, t: T, locale: Locale): string | null => {
  if (!iso) return null;
  const at = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T')).getTime();
  if (Number.isNaN(at)) return null;
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t('it.fp.net.secondsAgo', { n: formatNumber(s, locale) });
  if (s < 3600) return t('it.fp.net.minutesAgo', { n: formatNumber(Math.round(s / 60), locale) });
  if (s < 86400) return t('it.fp.net.hoursAgo', { n: formatNumber(Math.round(s / 3600), locale) });
  return t('it.fp.net.daysAgo', { n: formatNumber(Math.round(s / 86400), locale) });
};

// ── A number that counts up to its value ──────────────────────────────────────────────────────

export const CountUp = ({ value, format }: { value: number; format: (n: number) => string }): JSX.Element => {
  const reduce = usePrefersReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce) {
      setShown(value);
      from.current = value;
      return;
    }
    const a = from.current;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 700);
      setShown(Math.round(a + (value - a) * (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p))));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      from.current = value;
    };
  }, [value, reduce]);
  return <span className="tabular-nums">{format(shown)}</span>;
};

// ── The heartbeat ──────────────────────────────────────────────────────────────────────────────

const EKG = 'M0 16 H22 L26 13 L29 16 L32 4 L36 28 L39 16 H46 L50 13 L54 16 H70 L74 13 L77 16 L80 4 L84 28 L87 16 H94 L98 13 L102 16 H120';

/** A monitor trace: beating green while its server reports, flat and red when it stops. */
export const Heartbeat = ({ alive, className }: { alive: boolean; className?: string }): JSX.Element => {
  const visible = usePageVisible();
  return (
    <span className={cn('fpb-ekg h-7 w-24 shrink-0', !visible && 'fpb-paused', className)} aria-hidden>
      <svg viewBox="0 0 120 32" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {alive ? (
          <path d={EKG} stroke="var(--fp-ok-mark)" strokeOpacity={0.25} strokeWidth={2} />
        ) : (
          <path d="M0 16 H120" stroke="var(--fp-bad-mark)" strokeWidth={2} strokeDasharray="4 5" />
        )}
      </svg>
      {/* The beat: a window sliding over the same trace drawn bright. The trace slides back inside it
          by as much, so it stands still — and only transforms move, which costs no painting. */}
      {alive && (
        <span className="fpb-ekg-win">
          <svg viewBox="0 0 120 32" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={EKG} stroke="var(--fp-ok-mark)" strokeWidth={2.2} />
          </svg>
        </span>
      )}
    </span>
  );
};

// ── A machine's fullest memory, and its rings ──────────────────────────────────────────────────

export const memoryPct = (m: ItFpMachineDto): number | null => {
  const c = m.capacity;
  if (!c) return null;
  const parts = [c.usersCap ? c.users / c.usersCap : 0, c.fingersCap ? c.fingers / c.fingersCap : 0, c.recordsCap ? c.records / c.recordsCap : 0];
  return Math.round(Math.max(...parts) * 100);
};

// ── What needs attention ───────────────────────────────────────────────────────────────────────

export type AttentionFix = 'open' | 'sync' | 'clock' | 'link' | 'branch';
export interface Attention {
  key: string;
  tone: 'danger' | 'warning';
  what: string;
  detail: string;
  machine: ItFpMachineDto | null;
  server: ItFpServerDto | null;
  fix: AttentionFix;
}

/** «جهاز واحد», «جهازان», «3 أجهزة»: one and two have their own words, in Arabic and (for one) in English. */
export const machinesText = (n: number, t: T, locale: Locale): string =>
  n === 1 ? t('it.fp.mv.machines1') : n === 2 ? t('it.fp.mv.machines2') : t('it.fp.mv.machinesN', { n: formatNumber(n, locale) });

/**
 * One line per cause: a branch server that went silent takes all its machines with it, so it is one
 * problem with a count, not the same sentence once per machine.
 */
export const byCause = (issues: Attention[], servers: ItFpServerDto[], t: T, locale: Locale): Attention[] => {
  const down = new Map<string, Attention[]>();
  for (const a of issues) {
    if (a.machine && !a.machine.serverOnline) down.set(a.machine.serverId, [...(down.get(a.machine.serverId) ?? []), a]);
  }
  const done = new Set<string>();
  return issues.flatMap((a) => {
    const id = a.machine && !a.machine.serverOnline ? a.machine.serverId : null;
    const server = servers.find((s) => s.serverId === id);
    if (id === null || !server) return [a];
    if (done.has(id)) return [];
    done.add(id);
    const n = down.get(id)?.length ?? 1;
    const detail = n > 1 ? `${a.detail} · ${machinesText(n, t, locale)}` : a.detail;
    return [{ ...a, key: `down:${id}`, what: server.name, detail, machine: null, server, fix: 'branch' as const }];
  });
};

/** Only the problems, worst first, each with the action that fixes it. */
export const attentionFor = (
  machines: ItFpMachineDto[],
  servers: ItFpServerDto[],
  why: (m: ItFpMachineDto) => string | null,
  t: T,
  locale: Locale,
): Attention[] => {
  const out: Attention[] = [];
  for (const s of servers) {
    if (s.branch.id === null) out.push({ key: `link:${s.serverId}`, tone: 'warning', what: s.name, detail: t('it.fp.att.unlinked'), machine: null, server: s, fix: 'link' });
  }
  for (const m of machines) {
    const st = machineState(m);
    if (!st.online) {
      out.push({ key: `off:${m.key}`, tone: st.reason === 'off' ? 'warning' : 'danger', what: m.name, detail: why(m) ?? t('it.fp.state.offline'), machine: m, server: null, fix: st.reason === 'off' ? 'open' : 'sync' });
      continue;
    }
    if (m.clock !== null && Math.abs(m.clock.driftSeconds) >= CLOCK_WARN_SECONDS) {
      out.push({ key: `clock:${m.key}`, tone: 'warning', what: m.name, detail: t('it.fp.att.clock', { drift: clockText(m.clock, t, locale) }), machine: m, server: null, fix: 'clock' });
    }
    const pct = memoryPct(m);
    if (pct !== null && pct >= 85) {
      out.push({ key: `mem:${m.key}`, tone: pct >= 95 ? 'danger' : 'warning', what: m.name, detail: t('it.fp.att.memory', { pct: formatPercent(pct, locale) }), machine: m, server: null, fix: 'open' });
    }
  }
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'danger' ? -1 : 1));
};
