/**
 * Small shaded glyphs that say what a figure counts at a glance: an ingot for a metal's weight,
 * gold over silver for the total, a vault door, a drawer, a stack of bars, a building, and the
 * open work: metal in, metal out, a transfer, a key. Each is
 * drawn with lit and shadowed faces so it reads as an object, not a flat pictogram.
 */
import { useId, type ReactNode } from 'react';

export type StatIconKind =
  | 'gold'
  | 'silver'
  | 'total'
  | 'vault'
  | 'drawer'
  | 'bars'
  | 'companies'
  | 'receipt'
  | 'delivery'
  | 'transfer'
  | 'key';

const TONES = {
  gold: ['#fbe7a6', '#d9a640', '#8f6519'],
  silver: ['#f4f6f9', '#b4bcc8', '#69717d'],
  steel: ['#e9ebee', '#9ea3aa', '#4b4f56'],
} as const;

type Tone = keyof typeof TONES;

/** Three faces of a box seen from above-front: top lit, front mid, side in shadow. */
const Ingot = ({ id, tone, y = 0 }: { id: string; tone: Tone; y?: number }) => {
  const [hi, mid, lo] = TONES[tone];
  return (
    // A cast ingot: wider at the foot than the top, sloped sides, a stamped top face, a
    // specular streak across the front and a soft shadow underneath.
    <g transform={`translate(0 ${String(y)})`}>
      <defs>
        <linearGradient id={`${id}-t`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="0.35" stopColor={hi} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
        <linearGradient id={`${id}-f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={hi} />
          <stop offset="0.3" stopColor={mid} />
          <stop offset="0.55" stopColor={hi} />
          <stop offset="1" stopColor={lo} />
        </linearGradient>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={mid} />
          <stop offset="1" stopColor={lo} />
        </linearGradient>
      </defs>
      <ellipse cx="21" cy="24.6" rx="16" ry="1.6" fill="#000" opacity="0.35" />
      {/* Right flank, in shadow. */}
      <path d="M29.5 14 L33.5 24 L36 21 L32 11.5 Z" fill={`url(#${id}-s)`} />
      {/* Front, sloping out to the foot. */}
      <path d="M10.5 14 H29.5 L33.5 24 H6.5 Z" fill={`url(#${id}-f)`} />
      {/* Top face, lit. */}
      <path d="M10.5 14 L13.5 11.5 H32 L29.5 14 Z" fill={`url(#${id}-t)`} />
      {/* The stamp pressed into the top. */}
      <path
        d="M16 12.3 H27.2 L26.2 13.3 H15 Z"
        fill="none"
        stroke={lo}
        strokeOpacity="0.55"
        strokeWidth="0.5"
      />
      {/* Bevel catchlights along the top edges. */}
      <path d="M10.5 14 H29.5" stroke="#fff" strokeOpacity="0.85" strokeWidth="0.6" />
      <path d="M13.5 11.5 H32" stroke="#fff" strokeOpacity="0.5" strokeWidth="0.4" />
      <path d="M8.5 21.5 L31.6 19.5" stroke="#fff" strokeOpacity="0.18" strokeWidth="1.4" />
      <path d="M6.5 24 H33.5" stroke={lo} strokeWidth="0.6" />
    </g>
  );
};

const GLYPHS: Record<StatIconKind, (id: string) => ReactNode> = {
  gold: (id) => <Ingot id={id} tone="gold" y={5} />,
  silver: (id) => <Ingot id={id} tone="silver" y={5} />,
  total: (id) => (
    <>
      <Ingot id={`${id}-a`} tone="silver" y={10} />
      <g transform="translate(0 -1) scale(0.92) translate(1.7 0)">
        <Ingot id={`${id}-b`} tone="gold" y={1} />
      </g>
    </>
  ),
  vault: (id) => (
    <>
      <defs>
        <radialGradient id={`${id}-d`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#f4f6f9" />
          <stop offset="0.6" stopColor="#a3a9b2" />
          <stop offset="1" stopColor="#4b4f56" />
        </radialGradient>
      </defs>
      <rect x="5" y="5" width="30" height="30" rx="4" fill="#1d1f23" />
      <rect x="5" y="5" width="30" height="30" rx="4" fill="none" stroke="#5b6068" />
      <circle cx="20" cy="20" r="11" fill={`url(#${id}-d)`} />
      <circle cx="20" cy="20" r="6.5" fill="none" stroke="#2a2d32" strokeWidth="1.4" />
      {[0, 60, 120].map((a) => (
        <line
          key={a}
          x1="20"
          y1="13.5"
          x2="20"
          y2="26.5"
          stroke="#2a2d32"
          strokeWidth="1.2"
          transform={`rotate(${String(a)} 20 20)`}
        />
      ))}
      <circle cx="20" cy="20" r="2" fill="#e9ebee" />
    </>
  ),
  drawer: (id) => (
    <>
      <defs>
        <linearGradient id={`${id}-f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9dde2" />
          <stop offset="1" stopColor="#7d838c" />
        </linearGradient>
      </defs>
      <path d="M6 11 L10 6 H34 L34 11 Z" fill="#3a3d42" />
      <rect x="6" y="11" width="28" height="23" rx="2" fill="#24272b" />
      <path d="M8 17 L11 13 H35 V30 L32 34 H8 Z" fill="#5b6068" />
      <rect x="8" y="17" width="24" height="17" rx="1.5" fill={`url(#${id}-f)`} />
      <rect
        x="15"
        y="20"
        width="10"
        height="3.5"
        rx="0.8"
        fill="#f2f3f5"
        stroke="#6b717a"
        strokeWidth="0.6"
      />
      <rect x="16" y="28" width="8" height="1.8" rx="0.9" fill="#3a3d42" />
    </>
  ),
  bars: (id) => (
    <>
      <Ingot id={`${id}-a`} tone="gold" y={13} />
      <g transform="translate(-6 0)">
        <Ingot id={`${id}-b`} tone="gold" y={13} />
      </g>
      <g transform="translate(-3 0)">
        <Ingot id={`${id}-c`} tone="gold" y={3} />
      </g>
    </>
  ),
  companies: (id) => (
    <>
      <defs>
        <linearGradient id={`${id}-f`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#d9dde2" />
          <stop offset="1" stopColor="#8a909a" />
        </linearGradient>
      </defs>
      <path d="M9 12 L20 6 L31 12 Z" fill="#eef0f3" />
      <rect x="9" y="12" width="22" height="3" fill="#6b717a" />
      {[11.5, 17.5, 23.5].map((x) => (
        <rect key={x} x={x} y="16" width="4" height="13" fill={`url(#${id}-f)`} />
      ))}
      <rect x="7" y="29" width="26" height="3" fill="#4b4f56" />
      <rect x="6" y="32" width="28" height="2" fill="#2a2d32" />
    </>
  ),
  // Metal coming in: a gold-filled tray with an arrow dropping into it.
  receipt: (id) => (
    <>
      <defs>
        <linearGradient id={`${id}-t`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9dde2" />
          <stop offset="1" stopColor="#6b717a" />
        </linearGradient>
      </defs>
      <path d="M6 22 L10 18 H30 L34 22 V33 H6 Z" fill={`url(#${id}-t)`} />
      <path d="M6 22 H14 L16 26 H24 L26 22 H34 V33 H6 Z" fill="#3a3d42" />
      <Ingot id={`${id}-i`} tone="gold" y={10} />
      <path
        d="M20 3 V13 M15.5 9 L20 13.5 L24.5 9"
        fill="none"
        stroke="#2f7d4f"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  // Metal going out: a box lifting an ingot, the arrow pointing up and away.
  delivery: (id) => (
    <>
      <defs>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e9d9b0" />
          <stop offset="1" stopColor="#9c7b3c" />
        </linearGradient>
      </defs>
      <path d="M7 19 L20 14 L33 19 L20 24 Z" fill="#f3e7c6" />
      <path d="M7 19 L20 24 V36 L7 31 Z" fill={`url(#${id}-b)`} />
      <path d="M33 19 L20 24 V36 L33 31 Z" fill="#7d6230" />
      <path d="M20 24 V36" stroke="#5e4c14" strokeWidth="0.6" />
      <path
        d="M20 12 V3 M15.5 7 L20 2.5 L24.5 7"
        fill="none"
        stroke="#b5562b"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  // Between vaults: two ingots and the arrows that swap them.
  transfer: (id) => (
    <>
      <g transform="translate(-4 -6) scale(0.8)">
        <Ingot id={`${id}-a`} tone="gold" y={12} />
      </g>
      <g transform="translate(12 12) scale(0.8)">
        <Ingot id={`${id}-b`} tone="silver" y={12} />
      </g>
      <path
        d="M24 9 H33 M30 6 L33 9 L30 12"
        fill="none"
        stroke="#4b4f56"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 31 H7 M10 28 L7 31 L10 34"
        fill="none"
        stroke="#4b4f56"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  // A key out of its drawer: a polished brass bow and bit.
  key: (id) => (
    <>
      <defs>
        <radialGradient id={`${id}-k`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#fbe7a6" />
          <stop offset="0.55" stopColor="#d9a640" />
          <stop offset="1" stopColor="#8f6519" />
        </radialGradient>
      </defs>
      <circle cx="13" cy="20" r="8" fill={`url(#${id}-k)`} />
      <circle cx="13" cy="20" r="3.2" fill="#1d1f23" />
      <path d="M20 18 H35 V22 H32 V26 H29 V22 H26 V25 H23 V22 H20 Z" fill={`url(#${id}-k)`} />
      <path d="M20 18 H35" stroke="#fff" strokeOpacity="0.6" strokeWidth="0.8" />
    </>
  ),
};

export function StatIcon({ kind, size = 36 }: { kind: StatIconKind; size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]"
    >
      {GLYPHS[kind](`si${id}`)}
    </svg>
  );
}
