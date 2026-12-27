// The dashboard's figures, drawn as the vault draws things: metal, dials and ledger lines.
//
//   · `OwnerBars` — who holds what, biggest first: a bar graph with a value axis and gridlines,
//     gold at the foot of each bar and silver on top; the figures come on hover.
//   · `MetalDonut` — a whole in named parts (gold against silver, funds against companies) as a
//     doughnut drawn like the safe's combination dial: metal arcs, a ring of ticks, the share in
//     the hub; hovering a part shows its figures.
//   · `MetalSwitch` — all / gold / silver, with a small ingot for each metal; it drives both the
//     owners' columns and the metal doughnut.
//
// Colour rules: gold and silver are the series colours (checked for colour-blind separation);
// every value and name wears the text inks, never the series colour; each colour is always
// named beside it, so nothing is told by colour alone.
import { useId, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OwnerMark } from './OwnerMark';

export const METAL = { gold: '#cf9f38', silver: '#8199bd' } as const;

// ── The metal switch ────────────────────────────────────────────────────────────────────────────

/** Which metal the dashboard is reading: both, or one on its own. Shared by the bars and the dial. */
export type MetalFocus = 'all' | 'gold' | 'silver';

/** A small ingot drawn in perspective: the sloped top face lit, the front face in the metal. */
export const IngotIcon = ({
  metal,
  width = 22,
}: {
  metal: 'gold' | 'silver';
  width?: number;
}): JSX.Element => {
  const base = METAL[metal];
  return (
    <svg width={width} height={(width * 12) / 22} viewBox="0 0 22 12" aria-hidden="true">
      {/* top face */}
      <polygon points="5,1 17,1 20,5 2,5" fill={`color-mix(in srgb, ${base} 55%, white)`} />
      {/* front face */}
      <polygon points="2,5 20,5 21,11 1,11" fill={base} />
      {/* the shadowed bottom edge and a glint on the top face */}
      <rect x="1" y="10" width="20" height="1" fill={`color-mix(in srgb, ${base} 70%, black)`} />
      <line x1="7" y1="2.4" x2="13" y2="2.4" stroke="white" strokeOpacity="0.7" strokeWidth="0.8" />
    </svg>
  );
};

/**
 * The switch above the bars: all metals, gold, or silver. Picking one shows that metal alone —
 * in the owners' bars and in the dial — and picking it again returns to both.
 */
export const MetalSwitch = ({
  focus,
  onChange,
  allLabel,
  goldLabel,
  silverLabel,
}: {
  focus: MetalFocus;
  onChange: (next: MetalFocus) => void;
  allLabel: string;
  goldLabel: string;
  silverLabel: string;
}): JSX.Element => (
  <div
    role="radiogroup"
    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 p-1 text-xs dark:border-amber-500/15"
  >
    {(
      [
        ['all', allLabel],
        ['gold', goldLabel],
        ['silver', silverLabel],
      ] as const
    ).map(([key, label]) => {
      const on = focus === key;
      return (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => {
            onChange(on && key !== 'all' ? 'all' : key);
          }}
          className={`flex items-center gap-2 rounded-md px-3 py-1.5 font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-amber-400 ${
            on
              ? 'bg-amber-500/15 text-slate-900 dark:text-amber-100'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          {key === 'all' ? (
            <span className="flex -space-x-1.5 rtl:space-x-reverse">
              <IngotIcon metal="gold" width={16} />
              <IngotIcon metal="silver" width={16} />
            </span>
          ) : (
            <IngotIcon metal={key} />
          )}
          {label}
        </button>
      );
    })}
  </div>
);

// ── Who holds what: a bar graph ─────────────────────────────────────────────────────────────────

export interface OwnerRow {
  id: string;
  name: string;
  gold: number;
  silver: number;
}

/** The owners' hover card: the owner, each metal with its ingot, and their share of the total. */
const OwnerTooltip = ({
  active,
  payload,
  goldLabel,
  silverLabel,
  format,
  total,
  metals,
}: {
  active?: boolean;
  payload?: { payload?: OwnerRow & { value: number } }[];
  goldLabel: string;
  silverLabel: string;
  format: (grams: number) => string;
  total: number;
  /** Only the metals the switch shows: gold alone reads gold alone. */
  metals: ('gold' | 'silver')[];
}): JSX.Element | null => {
  const row = payload?.[0]?.payload;
  if (active !== true || row === undefined) return null;
  const share = total > 0 ? Math.round((row.value / total) * 100) : 0;
  return (
    <div className="min-w-52 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-amber-500/20 dark:bg-slate-950">
      <div className="mb-1.5 flex items-center gap-2">
        <OwnerMark companyId={row.id} name={row.name} size={22} />
        <span className="font-bold text-slate-900 dark:text-amber-100">{row.name}</span>
      </div>
      {metals.map((metal) => (
        <p key={metal} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            <IngotIcon metal={metal} width={14} />
            {metal === 'gold' ? goldLabel : silverLabel}
          </span>
          <span className="tabular-nums text-slate-900 dark:text-slate-100">
            {format(row[metal])}
          </span>
        </p>
      ))}
      <p className="mt-1 flex items-center justify-between gap-4 border-t border-slate-200 pt-1 dark:border-slate-800">
        <span className="text-slate-500 dark:text-slate-400">{share}%</span>
        <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
          {format(row.value)}
        </span>
      </p>
    </div>
  );
};

/** Under each bar: the owner's logo, and its name beneath it. */
const OWNER_TICK_W = 132;
const OwnerTick = ({
  x = 0,
  y = 0,
  payload,
  width,
  visibleTicksCount,
  rows,
}: {
  x?: number;
  y?: number;
  /** The axis's length and how many owners share it: each label keeps to its own bar's width. */
  width?: number;
  visibleTicksCount?: number;
  payload?: { index?: number; value?: string };
  rows: { id: string; name: string }[];
}): JSX.Element | null => {
  const row = payload?.index === undefined ? undefined : rows[payload.index];
  if (row === undefined) return null;
  const band =
    width !== undefined && visibleTicksCount !== undefined && visibleTicksCount > 0
      ? width / visibleTicksCount - 6
      : OWNER_TICK_W;
  const w = Math.max(40, Math.min(OWNER_TICK_W, band));
  return (
    <foreignObject x={x - w / 2} y={y + 4} width={w} height={66}>
      <div className="flex flex-col items-center gap-1 text-center" title={row.name}>
        <OwnerMark companyId={row.id} name={row.name} size={34} />
        <span className="block w-full truncate text-xs font-medium text-slate-700 dark:text-slate-300">
          {row.name}
        </span>
      </div>
    </foreignObject>
  );
};

/** Each bar's total above it, in the axis's short form, so the chart reads without hovering. */
const ValueLabels = ({ format }: { format: (grams: number) => string }): JSX.Element => (
  <LabelList
    dataKey="value"
    position="top"
    offset={8}
    fontSize={12}
    fontWeight={700}
    fill="currentColor"
    className="text-slate-800 dark:text-slate-100"
    formatter={(v: unknown) => format(Number(v))}
  />
);

/**
 * Who holds what, biggest first: a real bar graph — a value axis with light gridlines, one bar
 * per owner with gold at the foot and silver stacked on top, the names along the base. The figures
 * come on hover (or focus), so the chart itself stays clean.
 */
export const OwnerBars = ({
  rows,
  focus,
  goldLabel,
  silverLabel,
  format,
  axisFormat,
  empty,
}: {
  rows: OwnerRow[];
  focus: MetalFocus;
  goldLabel: string;
  silverLabel: string;
  /** Grams to the text the reader sees. */
  format: (grams: number) => string;
  /** Grams to a short axis label. */
  axisFormat: (grams: number) => string;
  empty: string;
}): JSX.Element => {
  const shown = (metal: 'gold' | 'silver'): boolean => focus === 'all' || focus === metal;
  const data = rows
    .map((row) => ({
      ...row,
      value: (shown('gold') ? row.gold : 0) + (shown('silver') ? row.silver : 0),
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);
  const total = data.reduce((sum, row) => sum + row.value, 0);
  // Biggest first in reading order: from the right in Arabic, with the value axis on that side too.
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  if (data.length === 0) {
    return <p className="py-10 text-sm text-slate-500 dark:text-slate-400">{empty}</p>;
  }

  return (
    <ResponsiveContainer width="100%" height={334}>
      <BarChart data={data} margin={{ top: 26, right: 8, left: 8, bottom: 4 }} barCategoryGap="28%">
        <defs>
          {(['gold', 'silver'] as const).map((metal) => (
            <linearGradient key={metal} id={`owner-bar-${metal}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={METAL[metal]} stopOpacity={0.8} />
              <stop offset="0.4" stopColor={`color-mix(in srgb, ${METAL[metal]} 70%, white)`} />
              <stop offset="1" stopColor={METAL[metal]} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid
          vertical={false}
          strokeDasharray="3 4"
          className="stroke-slate-200 dark:stroke-slate-800"
          stroke="currentColor"
        />
        <XAxis
          dataKey="name"
          interval={0}
          reversed={rtl}
          tickLine={false}
          axisLine={{ className: 'stroke-slate-300 dark:stroke-slate-700', stroke: 'currentColor' }}
          height={74}
          tick={<OwnerTick rows={data} />}
        />
        <YAxis
          width={52}
          tickLine={false}
          axisLine={false}
          fontSize={12}
          tick={{ fill: 'currentColor' }}
          className="text-slate-600 dark:text-slate-300"
          tickFormatter={axisFormat}
          orientation={rtl ? 'right' : 'left'}
        />
        <Tooltip
          cursor={{ fill: 'rgba(207, 159, 56, 0.08)' }}
          content={
            <OwnerTooltip
              goldLabel={goldLabel}
              silverLabel={silverLabel}
              format={format}
              total={total}
              metals={(['gold', 'silver'] as const).filter(shown)}
            />
          }
        />
        {shown('gold') && (
          <Bar
            dataKey="gold"
            stackId="metal"
            fill="url(#owner-bar-gold)"
            maxBarSize={44}
            radius={shown('silver') ? [0, 0, 0, 0] : [4, 4, 0, 0]}
          >
            {!shown('silver') && <ValueLabels format={axisFormat} />}
          </Bar>
        )}
        {shown('silver') && (
          <Bar
            dataKey="silver"
            stackId="metal"
            fill="url(#owner-bar-silver)"
            maxBarSize={44}
            radius={[4, 4, 0, 0]}
          >
            <ValueLabels format={axisFormat} />
          </Bar>
        )}
      </BarChart>
    </ResponsiveContainer>
  );
};

// ── A whole in named parts, as the safe's dial ─────────────────────────────────────────────────

const polar = (cx: number, cy: number, r: number, deg: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};

export interface DonutPart {
  key: string;
  label: string;
  value: number;
  colour: string;
  /** Drawn beside the part's name in the legend; a coloured dot when absent. */
  icon?: JSX.Element;
}

/**
 * A doughnut drawn as the vault door's combination dial: the parts as metal arcs with a 2px gap,
 * a ring of ticks around them (long every 30°), and the leading part's share set in the hub.
 * `focus` picks which part the hub reads and dims the rest; the legend names every part with its
 * share and weight, so nothing is told by colour alone.
 */
export const MetalDonut = ({
  parts,
  focus,
  format,
  empty,
}: {
  parts: DonutPart[];
  focus?: string | undefined;
  format: (grams: number) => string;
  empty: string;
}): JSX.Element => {
  const hubId = `donut-hub-${useId().replace(/:/g, '')}`;
  const [hover, setHover] = useState<string | null>(null);
  const live = parts.filter((p) => p.value > 0);
  const total = live.reduce((sum, p) => sum + p.value, 0);
  if (total <= 0) {
    return <p className="py-10 text-sm text-slate-500 dark:text-slate-400">{empty}</p>;
  }
  const picked = hover ?? focus;
  const lead =
    live.find((p) => p.key === picked) ?? [...live].sort((a, b) => b.value - a.value)[0] ?? live[0];
  const dim = (key: string): number => (picked === undefined || picked === key ? 1 : 0.25);
  const S = 200;
  const c = S / 2;
  const r = 66;
  const C = 2 * Math.PI * r;
  const gap = live.length > 1 ? 2.5 : 0;
  let start = 0;
  const arcs = live.map((p) => {
    const len = (p.value / total) * C;
    const out = { part: p, dash: Math.max(len - gap, 0.5), offset: -start };
    start += len;
    return out;
  });
  const share = (p: DonutPart): number => Math.round((p.value / total) * 100);
  const hovered = live.find((p) => p.key === hover);

  return (
    <figure className="relative">
      <svg
        viewBox={`0 0 ${String(S)} ${String(S)}`}
        className="mx-auto block w-full max-w-[16rem]"
        role="img"
        aria-label={live
          .map((p) => `${p.label} ${String(share(p))}% (${format(p.value)})`)
          .join('، ')}
        onMouseLeave={() => {
          setHover(null);
        }}
      >
        <defs>
          <radialGradient id={hubId} cx="0.4" cy="0.35" r="0.75">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="1" stopColor="#e9e2d0" stopOpacity="0.15" />
          </radialGradient>
        </defs>
        {/* The dial's ticks. */}
        {Array.from({ length: 60 }, (_, i) => i * 6).map((deg) => {
          const long = deg % 30 === 0;
          const [x1, y1] = polar(c, c, r + 19, deg);
          const [x2, y2] = polar(c, c, r + (long ? 29 : 25), deg);
          return (
            <line
              key={deg}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              strokeWidth={long ? 1.6 : 0.9}
              className="stroke-slate-400 dark:stroke-slate-500"
            />
          );
        })}
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          strokeWidth={24}
          className="stroke-slate-100 dark:stroke-slate-900"
        />
        {/* Each part as a metal arc from 12 o'clock; hover or focus one to read it. */}
        {arcs.map(({ part, dash, offset }) => (
          <circle
            key={part.key}
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke={part.colour}
            strokeOpacity={dim(part.key)}
            strokeWidth={hover === part.key ? 28 : 24}
            strokeDasharray={`${String(dash)} ${String(C)}`}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${String(c)} ${String(c)})`}
            tabIndex={0}
            aria-label={`${part.label} ${String(share(part))}% (${format(part.value)})`}
            className="cursor-pointer outline-none transition-[stroke-width,stroke-opacity]"
            onMouseEnter={() => {
              setHover(part.key);
            }}
            onFocus={() => {
              setHover(part.key);
            }}
            onBlur={() => {
              setHover(null);
            }}
          />
        ))}
        <circle
          cx={c}
          cy={c}
          r={r - 9}
          fill="none"
          stroke="#fff"
          strokeOpacity="0.35"
          strokeWidth={2}
          pointerEvents="none"
        />
        <circle cx={c} cy={c} r={r - 16} className="fill-white dark:fill-slate-950" />
        {/* The hub's sheen: bright on paper, only a glint in the dark, so the figure stays legible. */}
        <circle
          cx={c}
          cy={c}
          r={r - 16}
          fill={`url(#${hubId})`}
          className="opacity-100 dark:opacity-20"
        />
        <text
          x={c}
          y={c + 4}
          textAnchor="middle"
          className="fill-slate-900 dark:fill-slate-50"
          fontSize={30}
          fontWeight={800}
        >
          {lead ? `${String(share(lead))}%` : ''}
        </text>
        <text
          x={c}
          y={c + 22}
          textAnchor="middle"
          className="fill-slate-600 dark:fill-slate-300"
          fontSize={12}
          fontWeight={600}
        >
          {lead?.label}
        </text>
      </svg>
      {/* The hovered part's figures, floating over the dial's foot. */}
      {hovered && (
        <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto w-max rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-amber-500/20 dark:bg-slate-950">
          <span className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-amber-100">
            {hovered.icon ?? (
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: hovered.colour }} />
            )}
            {hovered.label}
          </span>
          <span className="mt-0.5 flex items-baseline justify-between gap-4">
            <span className="font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
              {share(hovered)}%
            </span>
            <span className="tabular-nums text-slate-500 dark:text-slate-400">
              {format(hovered.value)}
            </span>
          </span>
        </figcaption>
      )}
    </figure>
  );
};
