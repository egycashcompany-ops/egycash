// Memory of the machines, as a picture (owner, 2026-12-01: «make the memory section a graph … more
// attractive»). Three rings for the whole fleet — people, fingerprints, scan records: how full they
// are together — and under them the fullest machines, each with the bar of whatever fills it most,
// so the one about to run out is the first thing seen. Everything comes from the machines' last sync,
// refreshed with the page; a machine not synced yet simply is not counted.
import { type ItFpMachineDto, type Locale } from '@ecms/contracts';
import { cn } from '../../../shared/lib/cn';
import { formatNumber } from '../../../shared/lib/format';
import { type useT } from '../../../platform/localization/useT';

type T = ReturnType<typeof useT>;

const CSS = `
.fpm-rings{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.75rem}
.fpm-ring{display:flex;flex-direction:column;align-items:center;gap:.35rem;text-align:center}
.fpm-ring svg{width:100%;max-width:7.5rem;height:auto}
.fpm-track{fill:none;stroke:var(--l)}
.fpm-arc{fill:none;stroke-linecap:round;transition:stroke-dashoffset .9s cubic-bezier(.16,1,.3,1)}
.fpm-pct{font:700 20px/1 var(--mono);fill:var(--i)}
.fpm-row{display:grid;width:100%;grid-template-columns:minmax(0,1fr) 3.2rem;align-items:center;gap:.25rem .75rem;padding:.45rem .6rem;margin-inline:-.6rem;border-radius:.5rem;text-align:start;transition:background-color .15s}
.fpm-row:hover{background:var(--l2)}
.fpm-row:hover .fpm-name{color:rgb(var(--brand-600))}
.dark .fpm-row:hover .fpm-name{color:rgb(var(--brand-300))}
.fpm-row+.fpm-row{margin-top:.15rem}
@media (prefers-reduced-motion:reduce){.fpm-arc{transition:none}}
`;

type Kind = 'users' | 'fingers' | 'records';
const tone = (pct: number): string =>
  pct >= 90 ? 'var(--bad)' : pct >= 75 ? 'var(--wa)' : 'rgb(var(--brand-500))';
const pctOf = (used: number, cap: number): number =>
  cap > 0 ? Math.min(100, (used / cap) * 100) : 0;

const Ring = ({
  label,
  used,
  cap,
  locale,
}: {
  label: string;
  used: number;
  cap: number;
  locale: Locale;
}): JSX.Element => {
  const pct = pctOf(used, cap);
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="fpm-ring">
      <svg
        viewBox="0 0 110 110"
        role="img"
        aria-label={`${label}: ${formatNumber(Math.round(pct), locale)}%`}
      >
        <circle cx={55} cy={55} r={r} className="fpm-track" strokeWidth={11} />
        <circle
          cx={55}
          cy={55}
          r={r}
          className="fpm-arc"
          strokeWidth={11}
          stroke={tone(pct)}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          transform="rotate(-90 55 55)"
        />
        <text x={55} y={61} textAnchor="middle" className="fpm-pct" direction="ltr">
          {formatNumber(Math.round(pct), locale)}%
        </text>
      </svg>
      <span className="text-[13px] font-semibold">{label}</span>
      <span className="fps-mono fps-faint text-[11.5px]" dir="ltr">
        {formatNumber(used, locale)} / {formatNumber(cap, locale)}
      </span>
    </div>
  );
};

export const MemoryChart = ({
  machines,
  onOpen,
  t,
  locale,
}: {
  machines: ItFpMachineDto[];
  /** A machine in «fullest machines» was clicked: open its panel. */
  onOpen: (m: ItFpMachineDto) => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const known = machines.filter((m) => m.capacity != null);
  const sum = known.reduce(
    (a, m) => {
      const k = m.capacity;
      return k
        ? {
            // A counter whose cap the machine does not report (0) adds nothing: its use alone would
            // fill a ring no machine fills.
            u: a.u + (k.usersCap > 0 ? k.users : 0),
            uc: a.uc + k.usersCap,
            f: a.f + (k.fingersCap > 0 ? k.fingers : 0),
            fc: a.fc + k.fingersCap,
            r: a.r + (k.recordsCap > 0 ? k.records : 0),
            rc: a.rc + k.recordsCap,
          }
        : a;
    },
    { u: 0, uc: 0, f: 0, fc: 0, r: 0, rc: 0 },
  );
  const label: Record<Kind, string> = {
    users: t('it.fp.cap.users'),
    fingers: t('it.fp.cap.fingers'),
    records: t('it.fp.cap.records'),
  };
  // Each machine by what fills it most; the fullest first.
  const fullest = known
    .map((m) => {
      const k = m.capacity;
      const parts: [Kind, number][] = k
        ? [
            ['users', pctOf(k.users, k.usersCap)],
            ['fingers', pctOf(k.fingers, k.fingersCap)],
            ['records', pctOf(k.records, k.recordsCap)],
          ]
        : [];
      const top = parts.sort((a, b) => b[1] - a[1])[0] ?? (['users', 0] as [Kind, number]);
      return { m, kind: top[0], pct: top[1] };
    })
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 6);

  return (
    <div className="fps-sec">
      <style>{CSS}</style>
      <p className="fps-label mb-4">{t('it.fp.mem.title')}</p>
      {known.length === 0 ? (
        <p className="fps-dim text-[14px]">{t('it.fp.mem.none')}</p>
      ) : (
        <>
          <div className="fpm-rings">
            <Ring label={label.users} used={sum.u} cap={sum.uc} locale={locale} />
            <Ring label={label.fingers} used={sum.f} cap={sum.fc} locale={locale} />
            <Ring label={label.records} used={sum.r} cap={sum.rc} locale={locale} />
          </div>
          <p className="fps-label mb-3 mt-6">{t('it.fp.mem.fullest')}</p>
          <div>
            {fullest.map(({ m, kind, pct }) => (
              <button
                key={m.key}
                type="button"
                className="fpm-row"
                onClick={() => onOpen(m)}
                aria-label={`${t('it.fp.openMachine')}: ${m.name}`}
              >
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="fpm-name truncate text-[13px] font-medium">{m.name}</span>
                    <span className="fps-faint shrink-0 text-[11.5px]">{label[kind]}</span>
                  </div>
                  <div
                    className="fps-bar mt-1.5"
                    data-s={pct >= 90 ? 'down' : pct >= 75 ? 'busy' : 'live'}
                  >
                    <span style={{ transform: `scaleX(${String(pct / 100)})` }} />
                  </div>
                </div>
                <span
                  className={cn(
                    'fps-mono text-end text-[13px] font-semibold',
                    pct >= 90 ? 'fps-bad' : pct >= 75 ? 'fps-wa' : undefined,
                  )}
                  dir="ltr"
                >
                  {formatNumber(Math.round(pct), locale)}%
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
