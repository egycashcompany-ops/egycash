// IT › Fingerprint machines — the «control room» icon set (2026-12-14: «make 3D icons and things
// impressive»). Every icon is a small extruded glass tile drawn in SVG: a darker base under the face
// gives it depth, a gradient face lit from the top-left, a gloss across the top and the glyph pressed
// out of it with its own shadow. Plain SVG — sharp at any size, no WebGL, works on every PC — and it
// nests inside the data-flow drawing as well as in HTML.
import { useId, type SVGProps } from 'react';

export type Tone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'slate' | 'violet';

/** [lit face top, face bottom, extrusion side, glow]. */
const TONES: Record<Tone, [string, string, string, string]> = {
  indigo: ['#8b8cf8', '#4f46e5', '#312e81', '#6366f1'],
  violet: ['#c4a1ff', '#7c3aed', '#4c1d95', '#8b5cf6'],
  emerald: ['#6ee7b7', '#059669', '#064e3b', '#10b981'],
  amber: ['#fde68a', '#d97706', '#78350f', '#f59e0b'],
  rose: ['#fda4af', '#e11d48', '#881337', '#f43f5e'],
  sky: ['#7dd3fc', '#0284c7', '#0c4a6e', '#0ea5e9'],
  slate: ['#94a3b8', '#475569', '#1e293b', '#64748b'],
};

/** Glyphs on a 24-unit grid, drawn as strokes. */
export type Glyph =
  | 'fingerprint'
  | 'calendar'
  | 'monitor'
  | 'server'
  | 'users'
  | 'chip'
  | 'alert'
  | 'branch'
  | 'pulse'
  | 'records'
  | 'clock'
  | 'sync'
  | 'swap'
  | 'shield';

const GLYPHS: Record<Glyph, string[]> = {
  fingerprint: [
    'M7.2 5.6A8 8 0 0 1 19.9 11',
    'M4.2 9.5A8 8 0 0 1 5.6 7',
    'M4 13.4c0-.5 0-1 .05-1.4',
    'M8.4 20.3A12.5 12.5 0 0 0 9 13v-1.4a3 3 0 0 1 6 0V13c0 1.1-.1 2.2-.3 3.2',
    'M12 11.6V13c0 3-.7 5.8-2 8.2',
    'M17.9 14.6c-.2 2.3-.8 4.4-1.7 6.3',
    'M5.7 17.4c.3.9.6 1.7 1 2.5',
    'M14 19.6c-.3.8-.6 1.6-1 2.3',
  ],
  calendar: ['M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5z', 'M4 10h16', 'M8.5 3v4', 'M15.5 3v4', 'M8 14h.01', 'M12 14h.01', 'M16 14h.01', 'M8 17.5h.01', 'M12 17.5h.01'],
  monitor: ['M3.5 6A2 2 0 0 1 5.5 4h13a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z', 'M8.5 20.5h7', 'M12 16.5v4', 'M7 12.5l2.5-3 2.5 2 3-4 2 2.5'],
  server: ['M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M4 15a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M7.5 7.5h.01', 'M7.5 16.5h.01', 'M11 7.5h5', 'M11 16.5h5'],
  users: ['M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5', 'M16 4.7a3.5 3.5 0 0 1 0 6.6', 'M18 14.6c1.8.7 3 2.6 3 5.4'],
  chip: ['M7 9a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z', 'M10 4v3', 'M14 4v3', 'M10 17v3', 'M14 17v3', 'M4 10h3', 'M4 14h3', 'M17 10h3', 'M17 14h3'],
  alert: ['M10.3 4.2 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z', 'M12 9.5v4', 'M12 16.8h.01'],
  branch: ['M4 20.5V8l8-4.5L20 8v12.5', 'M9.5 20.5v-5h5v5', 'M8 10.5h.01', 'M12 10.5h.01', 'M16 10.5h.01', 'M2.5 20.5h19'],
  pulse: ['M3 12h4l2.5-6 5 12 2.5-6h4'],
  records: ['M6 4h9l4 4v12H6z', 'M15 4v4h4', 'M9 12h7', 'M9 15.5h7', 'M9 8.5h3'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3.5 2'],
  sync: ['M20 11a8 8 0 0 0-14.3-4.3L4 8.5', 'M4 4v4.5h4.5', 'M4 13a8 8 0 0 0 14.3 4.3l1.7-1.8', 'M20 20v-4.5h-4.5'],
  swap: ['M7 4 3.5 7.5 7 11', 'M3.5 7.5h13', 'M17 13l3.5 3.5L17 20', 'M20.5 16.5h-13'],
  shield: ['M12 3 5 6v5.5c0 4.2 2.9 7.9 7 9.5 4.1-1.6 7-5.3 7-9.5V6z', 'M9 12l2 2 4-4'],
};

export interface Icon3DProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  glyph: Glyph;
  tone?: Tone;
  /** The side of the tile, in px (or the width/height the parent SVG gives it). */
  size?: number;
  /** Dimmed and still: a branch that does not answer, a machine turned off. */
  muted?: boolean;
  /** A soft coloured light under the tile. */
  glow?: boolean;
  title?: string;
}

/** One extruded glass tile with its glyph. */
export const Icon3D = ({ glyph, tone = 'indigo', size = 48, muted = false, glow = true, title, ...rest }: Icon3DProps): JSX.Element => {
  const raw = useId().replace(/:/g, '');
  const id = (s: string) => `i3d-${raw}-${s}`;
  const [lit, base, side, light] = TONES[muted ? 'slate' : tone];
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      {...rest}
    >
      <defs>
        <linearGradient id={id('face')} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor={lit} />
          <stop offset="1" stopColor={base} />
        </linearGradient>
        <linearGradient id={id('gloss')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={id('glow')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={light} stopOpacity={muted ? 0 : 0.55} />
          <stop offset="1" stopColor={light} stopOpacity="0" />
        </radialGradient>
      </defs>
      {glow && <ellipse cx="32" cy="57" rx="25" ry="6" fill={`url(#${id('glow')})`} />}
      {/* The extrusion: the tile's darker body, showing under the face. */}
      <rect x="7" y="11" width="50" height="46" rx="14" fill={side} />
      <rect x="7" y="9" width="50" height="46" rx="14" fill={side} opacity="0.65" />
      {/* The face, lit from the top-left, with a fine bright rim. */}
      <rect x="7" y="5" width="50" height="46" rx="14" fill={`url(#${id('face')})`} />
      <rect x="7.6" y="5.6" width="48.8" height="44.8" rx="13.4" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.2" />
      {/* Gloss across the top half. */}
      <path d="M21 5.6h22a13.4 13.4 0 0 1 13.4 13.4v1.2C46 24 32 25 7.6 21.5V19A13.4 13.4 0 0 1 21 5.6z" fill={`url(#${id('gloss')})`} />
      {/* The glyph, pressed out: its shadow first, then itself. */}
      <g transform="translate(16 12) scale(1.3333)" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g stroke={side} strokeOpacity="0.75" strokeWidth="2.4" transform="translate(0.45 0.9)">
          {GLYPHS[glyph].map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        <g stroke="#fff" strokeWidth="2">
          {GLYPHS[glyph].map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      </g>
    </svg>
  );
};

/**
 * ECMS in the middle of the drawing: a glass sphere with the mark in it, a lit rim and a soft glow.
 * Drawn at (cx, cy) inside the parent SVG; `mark` draws the logo in a `size`-wide box centred there.
 */
export const HubSphere3D = ({
  cx,
  cy,
  r,
  live,
  mark,
}: {
  cx: number;
  cy: number;
  r: number;
  live: boolean;
  mark: JSX.Element;
}): JSX.Element => {
  const raw = useId().replace(/:/g, '');
  const id = (s: string) => `hub-${raw}-${s}`;
  return (
    <g>
      <defs>
        <radialGradient id={id('body')} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#6d6ff5" />
          <stop offset="0.45" stopColor="#3730a3" />
          <stop offset="1" stopColor="#111639" />
        </radialGradient>
        <radialGradient id={id('halo')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.55" stopColor="#6366f1" stopOpacity={live ? 0.45 : 0.15} />
          <stop offset="1" stopColor="#6366f1" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('rim')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c7d2fe" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
        <linearGradient id={id('gloss')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx={cx} cy={cy} r={r * 1.75} fill={`url(#${id('halo')})`} />
      {/* The sphere's shadow on the floor. */}
      <ellipse cx={cx} cy={cy + r + 12} rx={r * 0.85} ry={r * 0.14} fill="#000" opacity="0.35" />
      <circle cx={cx} cy={cy} r={r + 7} fill="none" stroke={`url(#${id('rim')})`} strokeOpacity="0.35" strokeWidth="2" />
      <circle cx={cx} cy={cy} r={r} fill={`url(#${id('body')})`} stroke={`url(#${id('rim')})`} strokeWidth="2.5" />
      <ellipse cx={cx - r * 0.12} cy={cy - r * 0.5} rx={r * 0.62} ry={r * 0.34} fill={`url(#${id('gloss')})`} />
      {mark}
    </g>
  );
};
