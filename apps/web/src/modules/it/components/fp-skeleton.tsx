// What the fingerprint pages show while they load: the page's own shape, so nothing jumps when the
// real thing arrives. Used twice — while a page's code is on its way (`FpPageSkeleton`, with the
// header) and while its data is (the bodies, under the real header).
//
// Kept apart from the pages and small, because it has to be here BEFORE them. One light passes over
// the whole of it, a single transform on the graphics card: forty blocks each running their own
// shimmer is what makes a loading screen stutter.
import type { ReactNode } from 'react';
import { useT } from '../../../platform/localization/useT';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { FP_PALETTE } from './fp-palette';

const CSS = `
.fpk{position:relative;display:grid;gap:16px;overflow:hidden;border-radius:22px}
.fpk::after{content:"";position:absolute;inset:0;pointer-events:none;transform:translateX(-100%);animation:fpk-light 1.7s ease-in-out infinite;
  background:linear-gradient(100deg,transparent 25%,rgba(255,255,255,.6) 50%,transparent 75%)}
.dark .fpk::after{background:linear-gradient(100deg,transparent 25%,rgba(165,180,252,.13) 50%,transparent 75%)}
@keyframes fpk-light{to{transform:translateX(100%)}}
[dir=rtl] .fpk::after{animation-direction:reverse}
/* A page that is ready at once never flashes its skeleton. */
.fpk-page{border-radius:28px;padding:18px;background:var(--fp-air),var(--fp-bg);animation:fpk-in .2s .12s both}
@keyframes fpk-in{from{opacity:0}}
.fpk-p{background:var(--fp-s1);border:1px solid var(--fp-line);border-radius:22px;overflow:hidden}
.fpk-b{display:block;border-radius:7px;background:var(--fp-track)}
.fpk-row{display:flex;align-items:center;gap:14px}
.fpk-t{display:grid;gap:8px;flex:1;min-width:0}
.fpk-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
.fpk-strip>div{padding:19px 18px}
.fpk-flow{height:clamp(300px,44vw,574px);background:var(--fp-sky);direction:ltr}
.fpk-flow svg{display:block;width:100%;height:100%}
.fpk-flow .f{fill:var(--fp-track)}.fpk-flow .l{fill:none;stroke:var(--fp-track);stroke-width:5}
.fpk-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;padding:16px}
.fpk-card{border:1px solid var(--fp-line);border-radius:20px;overflow:hidden;background:var(--fp-s2)}
.fpk-hero{display:grid;gap:14px;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr)}
@media (max-width:1060px){.fpk-hero{grid-template-columns:minmax(0,1fr)}}
.fpk-ring{width:100px;height:100px;border-radius:99px;border:8px solid var(--fp-track)}
@media (prefers-reduced-motion:reduce){.fpk::after{display:none}.fpk-page{animation:none}}
`;

const Bar = ({ w, h = 11, r }: { w: number | string; h?: number; r?: number }): JSX.Element => (
  <span
    className="fpk-b"
    style={{
      width: w,
      height: h,
      maxWidth: '100%',
      ...(r === undefined ? {} : { borderRadius: r }),
    }}
  />
);

/** Everything passes through here once, so the styles and the light are never forgotten. */
const Sheet = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): JSX.Element => (
  <>
    <style>{FP_PALETTE + CSS}</style>
    <div className={className === undefined ? 'fpk' : `fpk ${className}`} aria-hidden>
      {children}
    </div>
  </>
);

const times = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

// ── The pieces ──────────────────────────────────────────────────────────────────────────────────

const Strip = ({ cells }: { cells: number }): JSX.Element => (
  <div className="fpk-p fpk-strip">
    {times(cells).map((i) => (
      <div key={i} className="fpk-row">
        <Bar w={54} h={54} r={16} />
        <span className="fpk-t">
          <Bar w={52} h={22} />
          <Bar w="78%" />
        </span>
      </div>
    ))}
  </div>
);

const Rows = ({ rows, tabs = 0 }: { rows: number; tabs?: number }): JSX.Element => (
  <div className="fpk-p">
    <div
      className="fpk-row"
      style={{ padding: '18px 20px', borderBottom: '1px solid var(--fp-line)' }}
    >
      {tabs === 0 ? <Bar w={150} h={16} /> : times(tabs).map((i) => <Bar key={i} w={92} h={14} />)}
    </div>
    {times(rows).map((i) => (
      <div key={i} className="fpk-row" style={{ padding: '13px 20px' }}>
        <Bar w={36} h={36} r={11} />
        <span className="fpk-t">
          <Bar w={`${String(26 + ((i * 7) % 13))}%`} h={12} />
          <Bar w={`${String(17 + ((i * 5) % 9))}%`} h={9} />
        </span>
        <Bar w={96} h={30} r={10} />
      </div>
    ))}
  </div>
);

const Flow = (): JSX.Element => (
  <div className="fpk-p fpk-flow">
    <svg viewBox="0 0 1280 560" preserveAspectRatio="xMidYMid meet">
      {[96, 254, 412].map((y) => (
        <g key={y}>
          <path className="l" d={`M152,${String(y + 44)} C430,${String(y + 44)} 430,306 640,306`} />
          <rect className="f" x={58} y={y} width={82} height={88} rx={16} />
          <rect className="f" x={44} y={y + 100} width={110} height={11} rx={5} />
        </g>
      ))}
      {[186, 426].map((y) => (
        <g key={y}>
          <path className="l" d={`M792,306 C970,306 970,${String(y)} 1148,${String(y)}`} />
          <rect className="f" x={1152} y={y - 42} width={84} height={84} rx={16} />
          <rect className="f" x={1139} y={y + 54} width={110} height={11} rx={5} />
        </g>
      ))}
      <circle className="f" cx={716} cy={306} r={73} />
    </svg>
  </div>
);

const Cards = (): JSX.Element => (
  <div className="fpk-p">
    <div
      className="fpk-row"
      style={{ padding: '14px 18px', borderBottom: '1px solid var(--fp-line)' }}
    >
      <Bar w={56} h={56} r={16} />
      <span className="fpk-t">
        <Bar w={170} h={16} />
        <Bar w={110} />
      </span>
    </div>
    <div className="fpk-cards">
      {times(4).map((i) => (
        <div key={i} className="fpk-card">
          <Bar w="100%" h={158} r={0} />
          <div className="fpk-t" style={{ padding: 16, gap: 12 }}>
            <Bar w="56%" h={14} />
            <Bar w="38%" h={9} />
            <Bar w="100%" h={7} />
            <Bar w="100%" h={7} />
          </div>
        </div>
      ))}
    </div>
  </div>
);

const Branches = (): JSX.Element => (
  <div className="fpk-p fpk-strip" style={{ gap: 10, padding: 16 }}>
    {times(3).map((i) => (
      <div
        key={i}
        className="fpk-row"
        style={{ padding: 11, borderRadius: 16, background: 'var(--fp-s2)' }}
      >
        <Bar w={46} h={46} r={14} />
        <span className="fpk-t">
          <Bar w="62%" h={13} />
          <Bar w="44%" h={9} />
        </span>
      </div>
    ))}
  </div>
);

const Hero = (): JSX.Element => (
  <div className="fpk-hero">
    <div
      className="fpk-p"
      style={{
        display: 'grid',
        placeItems: 'center',
        minHeight: 440,
        background: 'var(--fp-stage)',
      }}
    >
      <Bar w="64%" h={270} r={26} />
    </div>
    <div className="fpk-p" style={{ padding: 22, display: 'grid', gap: 16, alignContent: 'start' }}>
      <Bar w={210} h={30} />
      <Bar w={120} />
      <div className="fpk-row" style={{ justifyContent: 'space-around', padding: '14px 0' }}>
        {times(3).map((i) => (
          <span key={i} className="fpk-ring" />
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {times(4).map((i) => (
          <Bar key={i} w="100%" h={66} r={16} />
        ))}
      </div>
    </div>
  </div>
);

const NetworkBody = (): JSX.Element => (
  <>
    <Strip cells={5} />
    <Flow />
    <Rows rows={3} />
    <Cards />
  </>
);
const MachineBody = (): JSX.Element => (
  <>
    <Hero />
    <Bar w="100%" h={64} r={20} />
    <Rows rows={6} tabs={5} />
  </>
);
const LeaversBody = (): JSX.Element => (
  <>
    <Branches />
    <Strip cells={4} />
    <Rows rows={5} tabs={3} />
  </>
);

// ── While the data is on its way: the bodies, under the page's real header ──────────────────────

export const NetworkSkeleton = (): JSX.Element => (
  <Sheet>
    <NetworkBody />
  </Sheet>
);
export const MachineSkeleton = (): JSX.Element => (
  <Sheet>
    <MachineBody />
  </Sheet>
);
export const SkelBranches = (): JSX.Element => (
  <Sheet>
    <Branches />
  </Sheet>
);
export const SkelStrip = ({ cells }: { cells: number }): JSX.Element => (
  <Sheet>
    <Strip cells={cells} />
  </Sheet>
);
export const SkelRows = ({ rows, tabs = 0 }: { rows: number; tabs?: number }): JSX.Element => (
  <Sheet>
    <Rows rows={rows} tabs={tabs} />
  </Sheet>
);

// ── While the page itself is ────────────────────────────────────────────────────────────────────

const BODIES = { network: NetworkBody, machine: MachineBody, leavers: LeaversBody } as const;

export const FpPageSkeleton = ({ page }: { page: keyof typeof BODIES }): JSX.Element => {
  const t = useT();
  const Body = BODIES[page];
  return (
    <PageContainer>
      <span className="sr-only" role="status">
        {t('common.loading')}
      </span>
      <Sheet className="fpk-page">
        <div className="fpk-row" style={{ padding: '4px 4px 2px' }}>
          <Bar w={96} h={40} r={99} />
          <span className="fpk-t">
            <Bar w={250} h={24} />
            <Bar w={170} />
          </span>
          <Bar w={180} h={48} r={16} />
        </div>
        <Body />
      </Sheet>
    </PageContainer>
  );
};
