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
import {
  MARK_BAND_PATH,
  MARK_HEIGHT,
  MARK_RIBBON_PATH,
  MARK_WIDTH,
} from '../../../shared/ui/brand-mark-paths';
import { HubSphere3D, Icon3D, type Glyph, type Tone } from './fp-icons3d';
import { usePropArt, type PropKey } from './fp-props';
import { machineState } from './terminal3d/machine-light';
import { usePrefersReducedMotion } from './fp-board';
import { type Lane } from './fp-signal';
import { type useT } from '../../../platform/localization/useT';

type T = ReturnType<typeof useT>;

const CSS = `
.fpf{padding:.75rem .5rem .5rem}
.fpf svg.fpf-svg{display:block;width:100%;height:auto;overflow:visible;direction:ltr}
.fpf text{font-family:inherit;unicode-bidi:plaintext}
.fpf-label{fill:var(--i2);font-weight:600;letter-spacing:.09em;text-transform:uppercase}
[dir=rtl] .fpf-label{letter-spacing:0;text-transform:none}
.fpf-sub{fill:var(--i3)}
.fpf-tile{fill:color-mix(in srgb,rgb(var(--brand-500)) 10%,var(--s));stroke:rgb(var(--brand-500));stroke-width:2}
.fpf-glow{fill:none;stroke:rgb(var(--brand-500));stroke-width:10;opacity:.14}
.fpf-down .fpf-tile{fill:var(--s2);stroke:color-mix(in srgb,var(--bad) 55%,var(--l))}
.fpf-down .fpf-icon{color:var(--i3)}
.fpf-icon{color:rgb(var(--brand-500))}
.dark .fpf-icon{color:rgb(var(--brand-400))}
.fpf-out .fpf-tile{fill:var(--s2);stroke:var(--l);stroke-width:1.5}
.fpf-out .fpf-icon{color:var(--i3)}
.fpf-line{fill:none;stroke-linecap:round}
.fpf-live{stroke:rgb(var(--brand-500));stroke-width:3;opacity:.9}
.fpf-dead{stroke:var(--bad);stroke-width:2;stroke-dasharray:6 7;opacity:.55}
.fpf-lost{fill:var(--bad)}
.fpf-break{fill:var(--s);stroke:var(--bad);stroke-width:2;animation:fpf-blink 1.6s ease-in-out infinite}
.fpf-break-x{stroke:var(--bad);stroke-width:2;stroke-linecap:round}
@keyframes fpf-blink{0%,100%{opacity:1}50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){.fpf-break{animation:none}}
.fpf-idle{stroke:var(--bus);stroke-width:2}
.fpf-dot{fill:rgb(var(--brand-400))}
.dark .fpf-dot{fill:#a5b4fc}
.fpf-b{cursor:pointer;outline:none}
.fpf-b .fpf-3d{transition:transform .2s cubic-bezier(.2,.7,.3,1),filter .2s}
.fpf-b:hover .fpf-3d,.fpf-b:focus-visible .fpf-3d{transform:translateY(-3px);filter:brightness(1.12)}
.fpf-focus{fill:none;stroke:rgb(var(--brand-400));stroke-width:2;opacity:0}
.fpf-b:focus-visible .fpf-focus{opacity:1}
.fpf-down .fpf-3d{opacity:.85}
.fpf-dim{opacity:.55;filter:grayscale(.6)}
@media (prefers-reduced-motion:reduce){.fpf-b .fpf-3d{transition:none}.fpf-b:hover .fpf-3d{transform:none}}
.fpf-disc{fill:#fff;stroke:rgba(99,102,241,.55);stroke-width:2.5;filter:drop-shadow(0 10px 18px rgba(79,70,229,.22))}
.fpf-disc[data-live=false]{stroke:rgba(148,163,184,.6)}
.dark .fpf-disc{fill:#11183a;stroke:rgba(129,140,248,.6)}
.fpf-halo{fill:none;stroke:rgba(99,102,241,.25);stroke-width:1.5;stroke-dasharray:3 7;transform-box:fill-box;transform-origin:center;animation:fpf-spin 24s linear infinite}
@keyframes fpf-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.fpf-halo{animation:none}}
.fpf-ring{fill:none;stroke:rgb(var(--brand-500));stroke-width:2;transform-box:fill-box;transform-origin:center;animation:fpf-ring 2.8s ease-out infinite}
@keyframes fpf-ring{0%{transform:scale(1);opacity:.5}100%{transform:scale(1.35);opacity:0}}
@media (prefers-reduced-motion:reduce){.fpf-ring{animation:none;opacity:.3}}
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

/** A smooth S-curve from one point to another, leaving and arriving level. */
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

const curve = (x1: number, y1: number, x2: number, y2: number): string => {
  const mx = (x1 + x2) / 2;
  return `M${String(x1)},${String(y1)} C${String(mx)},${String(y1)} ${String(mx)},${String(y2)} ${String(x2)},${String(y2)}`;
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
  // Real rendered objects; the drawn tiles only where this browser has no WebGL.
  const { art, failed } = usePropArt();
  const pic = (name: PropKey, x: number, y: number, w: number, h: number, extra?: string) =>
    art === null ? null : (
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
  const hubEnd = failed ? hubR : ringR;
  const outX = W - 40 - 76; // outputs' left edge
  const outs = [
    {
      key: 'hr',
      glyph: 'calendar' as Glyph,
      prop: 'calendar' as PropKey,
      tone: 'emerald' as Tone,
      label: t('it.fp.flow.hr'),
      sub: t('it.fp.flow.hrSub'),
      y: cy - 120,
    },
    {
      key: 'it',
      glyph: 'monitor' as Glyph,
      prop: 'monitor' as PropKey,
      tone: 'sky' as Tone,
      label: t('it.fp.flow.it'),
      sub: t('it.fp.flow.itSub'),
      y: cy + 120,
    },
  ];
  const anyLive = lanes.some((l) => l.servers.some((s) => s.online));
  const markW = 56;
  const markH = (markW * MARK_HEIGHT) / MARK_WIDTH;

  const key = (e: KeyboardEvent, go: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  };

  // Dots travelling along a curve: data on its way. Three per lit curve, evenly apart.
  const dots = (d: string, id: string, dur: number) =>
    reduce
      ? null
      : [0, 1, 2].map((i) => (
          <circle key={`${id}-${String(i)}`} r={3.6} className="fpf-dot">
            <animateMotion
              dur={`${String(dur)}s`}
              begin={`-${String((i * dur) / 3)}s`}
              repeatCount="indefinite"
              path={d}
            />
          </circle>
        ));

  return (
    <div className="fpf" ref={ref}>
      <style>{CSS}</style>
      <svg
        className="fpf-svg"
        viewBox={`0 0 ${String(W)} ${String(H)}`}
        role="group"
        aria-label={t('it.fp.flow.title')}
      >
        {/* Branch → ECMS: lit and moving while the branch's server reports, red dashes when silent. */}
        {lanes.map((lane, i) => {
          const y = top + i * step + tile / 2;
          const alive = lane.servers.some((s) => s.online);
          const d = curve(leftX + tile, y, hubX - hubEnd, cy);
          // Silent: the branch still tries — red dots set off and die out at a blinking break.
          const CUT = 0.42;
          const [bx, by] = curvePoint(leftX + tile, y, hubX - hubR, cy, CUT);
          return (
            <g key={`c-${lane.key}`}>
              <path d={d} className={`fpf-line ${alive ? 'fpf-live' : 'fpf-dead'}`} />
              {alive && dots(d, lane.key, 2.6)}
              {!alive &&
                !reduce &&
                [0, 1].map((k) => (
                  <circle key={k} r={3.4} className="fpf-lost" opacity={0}>
                    <animateMotion
                      dur="2.4s"
                      begin={`-${String(k * 1.2)}s`}
                      repeatCount="indefinite"
                      path={d}
                      keyPoints={`0;${String(CUT)}`}
                      keyTimes="0;1"
                      calcMode="linear"
                    />
                    <animate
                      attributeName="opacity"
                      dur="2.4s"
                      begin={`-${String(k * 1.2)}s`}
                      repeatCount="indefinite"
                      values="0;1;1;0"
                      keyTimes="0;0.15;0.75;1"
                    />
                  </circle>
                ))}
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
              <path d={d} className={`fpf-line ${anyLive ? 'fpf-live' : 'fpf-idle'}`} />
              {anyLive && dots(d, o.key, 2.2)}
            </g>
          );
        })}

        {/* The branches. */}
        {lanes.map((lane, i) => {
          const y0 = top + i * step;
          const alive = lane.servers.some((s) => s.online);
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
                {failed ? (
                  <Icon3D
                    glyph="fingerprint"
                    tone={alive ? 'indigo' : 'rose'}
                    x={leftX - 6}
                    y={y0 - 4}
                    width={tile + 12}
                    height={tile + 12}
                  />
                ) : (
                  pic(alive ? 'building' : 'buildingDark', leftX - 14, y0 - 14, tile + 28, tile + 28)
                )}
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
          {!failed && (
            <>
              {anyLive && <circle cx={hubX} cy={cy} r={ringR + 10} className="fpf-halo" />}
              <circle cx={hubX} cy={cy} r={ringR} className="fpf-disc" data-live={anyLive} />
            </>
          )}
          {failed && anyLive && <circle cx={hubX} cy={cy} r={hubR + 6} className="fpf-ring" />}
          {art ? (
            pic(anyLive ? 'hub' : 'hubDim', hubX - hubR * 1.45, cy - hubR * 1.5, hubR * 2.9, hubR * 2.9)
          ) : !failed ? null : (
          <HubSphere3D
            cx={hubX}
            cy={cy}
            r={hubR}
            live={anyLive}
            mark={
              <svg
                x={hubX - markW / 2}
                y={cy - markH / 2}
                width={markW}
                height={markH}
                viewBox={`0 0 ${String(MARK_WIDTH)} ${String(MARK_HEIGHT)}`}
                style={{ color: '#fff', filter: 'drop-shadow(0 2px 3px rgba(10,10,40,.55))' }}
              >
                <path d={MARK_RIBBON_PATH} fill="currentColor" />
                <path d={MARK_BAND_PATH} fill="currentColor" />
              </svg>
            }
          />
          )}
          <text x={hubX} y={failed ? cy + hubR + 40 : cy + ringR + 26} textAnchor="middle" fontSize={14} className="fpf-label">
            ECMS
          </text>
        </g>

        {/* Where it lands. */}
        {outs.map((o) => {
          return (
            <g key={o.key} className="fpf-out" aria-hidden>
              {failed ? (
                <Icon3D glyph={o.glyph} tone={o.tone} muted={!anyLive} x={outX - 6} y={o.y - 46} width={88} height={88} />
              ) : (
                pic(o.prop, outX - 22, o.y - 62, 120, 120, anyLive ? undefined : 'fpf-dim')
              )}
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
    </div>
  );
};
