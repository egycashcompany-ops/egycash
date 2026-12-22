// How the data travels, drawn left to right (owner's reference, 2026-12-01: «something like that, and
// the data is moving to ECMS»): every branch on the left, its scans running along a curve into ECMS in
// the middle, and on the right where ECMS puts them — HR's daily attendance and this IT page.
//
// Only real state: a branch whose server reports has a lit curve with dots moving into ECMS; a branch
// not heard from has a still red dashed curve and a dimmed tile. More branches add more tiles down the
// left (tiles shrink a little past six), and the drawing scales with the width it is given.
// Clicking a branch brings its block below into view.
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { type Locale } from '@ecms/contracts';
import { formatNumber } from '../../../shared/lib/format';
import { usePropArt, type PropKey } from './fp-props';
import { machineState } from './terminal3d/machine-light';
import { usePrefersReducedMotion } from './fp-board';
import { type Lane } from './fp-signal';
import { type useT } from '../../../platform/localization/useT';

type T = ReturnType<typeof useT>;

const CSS = `
.fpf{padding:.75rem .5rem .5rem}
/* Three layers in one set of coordinates: the glow, the drawing, and what moves over it. Whatever moves
   is its own element moved by transform and opacity only, so the graphics card carries it and nothing is
   painted again. Moving parts INSIDE the drawing had the browser repaint all of it on every frame. */
.fpf-plane{position:relative;direction:ltr}
.fpf-layer{position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none}
.fpf svg.fpf-svg{position:relative;display:block;width:100%;height:auto;overflow:visible}
.fpf text{font-family:inherit;unicode-bidi:plaintext}
.fpf-label{fill:var(--fp-ink);font-weight:700;letter-spacing:.09em;text-transform:uppercase}
[dir=rtl] .fpf-label{letter-spacing:0;text-transform:none}
.fpf-sub{fill:var(--fp-mute)}
.fpf-tile{fill:color-mix(in srgb,var(--fp-br) 10%,var(--s));stroke:var(--fp-br);stroke-width:2}
.fpf-glow{fill:none;stroke:var(--fp-br);stroke-width:15;opacity:.16}
.fpf-down .fpf-tile{fill:var(--s2);stroke:color-mix(in srgb,var(--bad) 55%,var(--l))}
.fpf-down .fpf-icon{color:var(--i3)}
.fpf-icon{color:var(--fp-br)}
.fpf-out .fpf-tile{fill:var(--s2);stroke:var(--l);stroke-width:1.5}
.fpf-out .fpf-icon{color:var(--i3)}
.fpf-line{fill:none;stroke-linecap:round}
.fpf-live{stroke:var(--fp-br);stroke-width:4}
.fpf-dead{stroke:var(--fp-bad-fill);stroke-width:2.5;stroke-dasharray:6 7;opacity:.75}
.fpf-break{fill:var(--s);stroke:var(--bad);stroke-width:2}
.fpf-break-x{stroke:var(--bad);stroke-width:2;stroke-linecap:round}
.fpf-idle{stroke:var(--bus);stroke-width:2}
.fpf-dot{position:absolute;left:-6.5px;top:-6.5px;width:13px;height:13px;border-radius:99px;background:var(--fp-packet);border:2.5px solid var(--fp-br-solid);opacity:0;will-change:transform,opacity}
.fpf-dot[data-lost=true]{left:-3.5px;top:-3.5px;width:7px;height:7px;border:0;background:var(--fp-bad-fill)}
.fpf-sun{position:absolute;border-radius:99px;background:radial-gradient(closest-side,color-mix(in srgb,var(--fp-br) 42%,transparent) 35%,transparent);animation:fpf-sun 3.4s ease-in-out infinite;will-change:transform,opacity}
@keyframes fpf-sun{50%{transform:scale(1.1);opacity:.75}}
@media (prefers-reduced-motion:reduce){.fpf-sun{animation:none}}
.fpf-b{cursor:pointer;outline:none}
.fpf-b .fpf-3d{transition:transform .2s cubic-bezier(.2,.7,.3,1),filter .2s}
.fpf-b:hover .fpf-3d,.fpf-b:focus-visible .fpf-3d{transform:translateY(-3px);filter:brightness(1.12)}
.fpf-focus{fill:none;stroke:var(--fp-br);stroke-width:2;opacity:0}
.fpf-b:focus-visible .fpf-focus{opacity:1}
.fpf-down .fpf-3d{opacity:.85}
.fpf-dim{opacity:.55;filter:grayscale(.6)}
@media (prefers-reduced-motion:reduce){.fpf-b .fpf-3d{transition:none}.fpf-b:hover .fpf-3d{transform:none}}
.fpf-disc{fill:var(--fp-hub);stroke:var(--fp-br);stroke-width:3;filter:drop-shadow(0 14px 22px color-mix(in srgb,var(--fp-br-solid) 45%,transparent))}
.fpf-disc[data-live=false]{stroke:var(--fp-line2)}
.fpf-halo{position:absolute;animation:fpf-spin 24s linear infinite;will-change:transform}
.fpf-halo circle{fill:none;stroke:var(--fp-br-line);stroke-width:2;stroke-dasharray:3 7}
@keyframes fpf-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.fpf-halo{animation:none}}
`;

const useWidth = (): [RefObject<HTMLDivElement>, number] => {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setW(Math.round(e.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
};

/** The point a fraction `f` along that S-curve (where a silent branch's signal is cut). */
const curvePoint = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  f: number,
): [number, number] => {
  const mx = (x1 + x2) / 2;
  const u = 1 - f;
  const x = u * u * u * x1 + 3 * u * u * f * mx + 3 * u * f * f * mx + f * f * f * x2;
  const y = u * u * u * y1 + 3 * u * u * f * y1 + 3 * u * f * f * y2 + f * f * f * y2;
  return [x, y];
};

/** A smooth S-curve from one point to another, leaving and arriving level. */
export const curve = (x1: number, y1: number, x2: number, y2: number): string => {
  const mx = (x1 + x2) / 2;
  return `M${String(x1)},${String(y1)} C${String(mx)},${String(y1)} ${String(mx)},${String(y2)} ${String(x2)},${String(y2)}`;
};

/**
 * One dot travelling along that curve, again and again: data on its way. `lost` is a silent branch's
 * signal, which sets off and dies out at the cut. The path is walked in steps of equal distance, and
 * given to the browser once as an animation of transform and opacity.
 */
export const Packet = ({ from, to, until = 1, seconds, start, lost = false }: {
  from: readonly [number, number];
  to: readonly [number, number];
  until?: number;
  seconds: number;
  /** How far into its run it already is, so several on one line are evenly apart. */
  start: number;
  lost?: boolean;
}): JSX.Element => {
  const ref = useRef<HTMLElement>(null);
  const [x1, y1] = from;
  const [x2, y2] = to;
  useEffect(() => {
    const STEPS = 28;
    const points = Array.from({ length: STEPS + 1 }, (_, i) => curvePoint(x1, y1, x2, y2, (i / STEPS) * until));
    const gone = [0];
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1] as [number, number];
      const [bx, by] = points[i] as [number, number];
      gone.push((gone[i - 1] as number) + Math.hypot(bx - ax, by - ay));
    }
    const whole = gone[STEPS] || 1;
    const fadeOut = lost ? 0.25 : 0.06;
    const run = ref.current?.animate(
      points.map(([x, y], i) => {
        const offset = (gone[i] as number) / whole;
        return { offset, transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`, opacity: Math.min(1, offset / 0.08, (1 - offset) / fadeOut) };
      }),
      { duration: seconds * 1000, delay: -start * seconds * 1000, iterations: Infinity },
    );
    return () => run?.cancel();
  }, [x1, y1, x2, y2, until, seconds, start, lost]);
  return <i ref={ref} className="fpf-dot" data-lost={lost} />;
};

export const DataFlow = ({
  lanes,
  onBranch,
  t,
  locale,
}: {
  lanes: Lane[];
  onBranch: (laneKey: string) => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const reduce = usePrefersReducedMotion();
  const [ref, width] = useWidth();
  const { art } = usePropArt();
  const pic = (name: PropKey, x: number, y: number, w: number, h: number, extra?: string) => (
    <image href={art[name]} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet" className={extra} />
  );
  const fmt = (n: number) => formatNumber(n, locale);

  const W = Math.max(600, width);
  const n = Math.max(1, lanes.length);
  const tile = n <= 6 ? 96 : 72; // a branch tile's side
  const gap = n <= 6 ? 62 : 44; // room under it for its name
  const step = tile + gap;
  const top = 24;
  const H = Math.max(top + n * step, 420);
  const cy = H / 2;
  const leftX = 40; // tiles' left edge
  const hubX = W * 0.56;
  const hubR = 56;
  // With the 3D mark the lines end a little inside its edges, so they run into it, not short of it.
  const ringR = hubR * 1.3;
  const hubEnd = ringR;
  const outX = W - 40 - 76; // outputs' left edge
  const outs = [
    {
      key: 'hr',
      prop: 'calendar' as PropKey,
      label: t('it.fp.flow.hr'),
      sub: t('it.fp.flow.hrSub'),
      y: cy - 120,
    },
    {
      key: 'it',
      prop: 'monitor' as PropKey,
      label: t('it.fp.flow.it'),
      sub: t('it.fp.flow.itSub'),
      y: cy + 120,
    },
  ];
  const anyLive = lanes.some((l) => l.servers.some((s) => s.online));

  const key = (e: KeyboardEvent, go: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  };

  const CUT = 0.42;
  const laneY = (i: number): number => top + i * step + tile / 2;
  const isLive = (lane: Lane): boolean => lane.servers.some((s) => s.online);
  // The layers over and under the drawing use its own units, scaled as the drawing scales.
  const layer = { width: W, height: H, transform: width < W ? `scale(${String(width / W)})` : undefined };
  const sunR = ringR * 2.3;
  const haloR = ringR + 10;

  return (
    <div className="fpf" ref={ref}>
      <style>{CSS}</style>
      <div className="fpf-plane">
      <div className="fpf-layer" style={layer} aria-hidden>
        {anyLive && <i className="fpf-sun" style={{ left: hubX - sunR, top: cy - sunR, width: sunR * 2, height: sunR * 2 }} />}
      </div>
      <svg
        className="fpf-svg"
        viewBox={`0 0 ${String(W)} ${String(H)}`}
        role="group"
        aria-label={t('it.fp.flow.title')}
      >
        {/* Branch → ECMS: lit while the branch's server reports, red dashes when silent. */}
        {lanes.map((lane, i) => {
          const y = laneY(i);
          const alive = isLive(lane);
          const d = curve(leftX + tile, y, hubX - hubEnd, cy);
          const [bx, by] = curvePoint(leftX + tile, y, hubX - hubEnd, cy, CUT);
          return (
            <g key={`c-${lane.key}`}>
              {alive && <path d={d} className="fpf-glow" />}
              <path d={d} className={`fpf-line ${alive ? 'fpf-live' : 'fpf-dead'}`} />
              {!alive && (
                <g>
                  <circle cx={bx} cy={by} r={8} className="fpf-break" />
                  <path
                    d={`M${String(bx - 3.2)},${String(by - 3.2)} L${String(bx + 3.2)},${String(by + 3.2)} M${String(bx + 3.2)},${String(by - 3.2)} L${String(bx - 3.2)},${String(by + 3.2)}`}
                    className="fpf-break-x"
                  />
                </g>
              )}
            </g>
          );
        })}
        {/* ECMS → where the data lands. */}
        {outs.map((o) => {
          const d = curve(hubX + hubEnd, cy, outX, o.y);
          return (
            <g key={`o-${o.key}`}>
              {anyLive && <path d={d} className="fpf-glow" />}
              <path d={d} className={`fpf-line ${anyLive ? 'fpf-live' : 'fpf-idle'}`} />
            </g>
          );
        })}

        {/* The branches. */}
        {lanes.map((lane, i) => {
          const y0 = top + i * step;
          const alive = isLive(lane);
          const live = lane.machines.filter((m) => machineState(m).online).length;
          const total = lane.machines.length;
          const label = `${lane.label}: ${t('it.fp.flow.machines', { live: fmt(live), total: fmt(total) })}`;
          return (
            <g
              key={`b-${lane.key}`}
              className={`fpf-b ${alive ? '' : 'fpf-down'}`}
              role="button"
              tabIndex={0}
              aria-label={label}
              onClick={() => onBranch(lane.key)}
              onKeyDown={(e) => key(e, () => onBranch(lane.key))}
            >
              <title>{label}</title>
              <rect x={leftX - 6} y={y0 - 6} width={tile + 12} height={tile + 12} rx={24} className="fpf-focus" />
              <g className="fpf-3d" style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
                {pic(alive ? 'building' : 'buildingDark', leftX - 14, y0 - 14, tile + 28, tile + 28)}
              </g>
              <text
                x={leftX + tile / 2}
                y={y0 + tile + 22}
                textAnchor="middle"
                fontSize={14}
                className="fpf-label"
              >
                {lane.label}
              </text>
              <text
                x={leftX + tile / 2}
                y={y0 + tile + 40}
                textAnchor="middle"
                fontSize={12.5}
                className={alive ? 'fpf-sub' : ''}
                style={alive ? undefined : { fill: 'var(--bad)' }}
              >
                {alive
                  ? t('it.fp.flow.machines', { live: fmt(live), total: fmt(total) })
                  : t('it.fp.flow.silent')}
              </text>
            </g>
          );
        })}

        {/* ECMS, in the middle. */}
        <g aria-hidden>
          <circle cx={hubX} cy={cy} r={ringR} className="fpf-disc" data-live={anyLive} />
          {pic(anyLive ? 'hub' : 'hubDim', hubX - hubR * 1.45, cy - hubR * 1.5, hubR * 2.9, hubR * 2.9)}
          <text x={hubX} y={cy + ringR + 26} textAnchor="middle" fontSize={14} className="fpf-label">
            ECMS
          </text>
        </g>

        {/* Where it lands. */}
        {outs.map((o) => {
          return (
            <g key={o.key} className="fpf-out" aria-hidden>
              {pic(o.prop, outX - 22, o.y - 62, 120, 120, anyLive ? undefined : 'fpf-dim')}
              <text
                x={outX + 38}
                y={o.y + 62}
                textAnchor="middle"
                fontSize={13.5}
                className="fpf-label"
              >
                {o.label}
              </text>
              <text
                x={outX + 38}
                y={o.y + 80}
                textAnchor="middle"
                fontSize={12}
                className="fpf-sub"
              >
                {o.sub}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="fpf-layer" style={layer} aria-hidden>
        {anyLive && (
          <svg className="fpf-halo" style={{ left: hubX - haloR - 2, top: cy - haloR - 2 }} width={haloR * 2 + 4} height={haloR * 2 + 4}>
            <circle cx={haloR + 2} cy={haloR + 2} r={haloR} />
          </svg>
        )}
        {/* Three to a line that carries data; two that set off from a silent branch and die out at the cut. */}
        {!reduce &&
          lanes.map((lane, i) =>
            (isLive(lane) ? [0, 1 / 3, 2 / 3] : [0, 1 / 2]).map((start) => (
              <Packet
                key={`${lane.key}-${String(start)}`}
                from={[leftX + tile, laneY(i)]}
                to={[hubX - hubEnd, cy]}
                start={start}
                {...(isLive(lane) ? { seconds: 2.6 } : { seconds: 2.4, until: CUT, lost: true })}
              />
            )),
          )}
        {!reduce &&
          anyLive &&
          outs.map((o) =>
            [0, 1 / 3, 2 / 3].map((start) => (
              <Packet key={`${o.key}-${String(start)}`} from={[hubX + hubEnd, cy]} to={[outX, o.y]} start={start} seconds={2.2} />
            )),
          )}
      </div>
      </div>
    </div>
  );
};
