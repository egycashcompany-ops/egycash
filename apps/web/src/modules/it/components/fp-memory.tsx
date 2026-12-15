// Memory of the machines (owner, 2026-12-01: «make the memory section a graph … more attractive»;
// 2026-12-15: «enhance this section because it looks so bad»). Three gauges for the whole fleet —
// people, fingerprints, scan records — drawn like a machine page's own, and under them the fullest
// machines as short rows: the machine, what fills it, a bar and the share. Warn from 80 % (the
// page's «nearly full»), bad from 95 %. Everything comes from the machines' last sync; a machine not
// synced yet is not counted.
import { type ItFpMachineDto, type Locale } from '@ecms/contracts';
import { formatNumber } from '../../../shared/lib/format';
import { type useT } from '../../../platform/localization/useT';
import { fillTone, Gauge } from './fp-floor';
import { TERMINAL_ART, type PropArt } from './fp-props';
import { stateLight } from './terminal3d/machine-light';

type T = ReturnType<typeof useT>;

const CSS = `
.fpm{padding:16px 20px 18px}
.fpm-gauges{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.fpm-gauges .fpo-gauge{margin:0}
.fpm-head{font-size:13px;font-weight:700;margin:22px 4px 6px}
.fpm-row{display:grid;grid-template-columns:48px minmax(0,1fr) minmax(80px,42%) 46px;align-items:center;gap:12px;width:100%;
  padding:7px 10px;border-radius:14px;border:1px solid transparent;text-align:start;color:inherit;background:none;font:inherit;transition:background-color .15s,border-color .15s}
.fpm-row:hover{background:var(--fp-tint);border-color:var(--fp-line)}
.fpm-row:focus-visible{outline:2px solid var(--fp-br);outline-offset:1px}
.fpm-row img{width:48px;height:48px;object-fit:contain;transform:scale(1.3)}
.fpm-name{display:block;font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpm-row:hover .fpm-name{color:var(--fp-br-ink)}
.fpm-what{display:block;font-size:12px;color:var(--fp-mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpm-bar{height:8px;border-radius:99px;background:var(--fp-track);overflow:hidden}
.fpm-bar>i{display:block;height:100%;border-radius:inherit;background:var(--fp-br);transform-origin:left center;transition:transform .9s cubic-bezier(.16,1,.3,1)}
[dir=rtl] .fpm-bar>i{transform-origin:right center}
.fpm-bar[data-t=warn]>i{background:var(--fp-warn-fill)}.fpm-bar[data-t=bad]>i{background:var(--fp-bad-fill)}
.fpm-pct{font-size:14px;font-weight:800;text-align:end;font-variant-numeric:tabular-nums}
.fpm-pct[data-t=warn]{color:var(--fp-warn)}.fpm-pct[data-t=bad]{color:var(--fp-bad)}
@media (max-width:560px){.fpm-gauges{grid-template-columns:minmax(0,1fr)}
  .fpm-row{grid-template-columns:48px minmax(0,1fr) 46px}.fpm-bar{grid-column:2/-1}}
@media (prefers-reduced-motion:reduce){.fpm-bar>i{transition:none}}
`;

type Kind = 'users' | 'fingers' | 'records';
const pctOf = (used: number, cap: number): number =>
  cap > 0 ? Math.min(100, (used / cap) * 100) : 0;

/** Each machine by what fills it most; the fullest first. */
export const fullestMachines = (
  machines: ItFpMachineDto[],
  limit: number,
): { m: ItFpMachineDto; kind: Kind; used: number; cap: number; pct: number }[] =>
  machines
    .flatMap((m) => {
      const k = m.capacity;
      if (!k) return [];
      const parts: { kind: Kind; used: number; cap: number }[] = [
        { kind: 'users', used: k.users, cap: k.usersCap },
        { kind: 'fingers', used: k.fingers, cap: k.fingersCap },
        { kind: 'records', used: k.records, cap: k.recordsCap },
      ];
      const top = parts
        .map((p) => ({ ...p, pct: pctOf(p.used, p.cap) }))
        .sort((a, b) => b.pct - a.pct)[0];
      return top ? [{ m, ...top }] : [];
    })
    .sort((a, b) => b.pct - a.pct)
    .slice(0, limit);

export const MemoryChart = ({
  machines,
  art,
  onOpen,
  t,
  locale,
}: {
  machines: ItFpMachineDto[];
  art: PropArt;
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
            // fill a gauge no machine fills.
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
  const fullest = fullestMachines(known, 5);
  const num = (n: number) => formatNumber(n, locale);

  return (
    <div className="fpm">
      <style>{CSS}</style>
      {known.length === 0 ? (
        <p className="fpo-sub py-2">{t('it.fp.mem.none')}</p>
      ) : (
        <>
          <div className="fpm-gauges">
            <Gauge art={art} prop="people" label={label.users} used={sum.u} cap={sum.uc} locale={locale} />
            <Gauge art={art} prop="fingerprint" label={label.fingers} used={sum.f} cap={sum.fc} locale={locale} />
            <Gauge art={art} prop="records" label={label.records} used={sum.r} cap={sum.rc} locale={locale} />
          </div>
          <h3 className="fpm-head">{t('it.fp.mem.fullest')}</h3>
          <div>
            {fullest.map(({ m, kind, used, cap, pct }) => {
              const tn = fillTone(pct);
              return (
                <button
                  key={m.key}
                  type="button"
                  className="fpm-row"
                  onClick={() => onOpen(m)}
                  aria-label={`${t('it.fp.openMachine')}: ${m.name}`}
                >
                  <img src={TERMINAL_ART[stateLight(m)]} alt="" decoding="async" />
                  <span className="min-w-0">
                    <span className="fpm-name">{m.name}</span>
                    <span className="fpm-what fpo-num">
                      {label[kind]} · {num(used)} / {num(cap)}
                    </span>
                  </span>
                  <span className="fpm-bar" data-t={tn} aria-hidden>
                    <i style={{ transform: `scaleX(${String(pct / 100)})` }} />
                  </span>
                  <span className="fpm-pct" data-t={tn}>
                    {num(Math.round(pct))}%
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
