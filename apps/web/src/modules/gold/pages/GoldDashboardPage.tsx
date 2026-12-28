// لوحة التحكم — the vault board.
//
// The gold dashboard, built to decide from and laid out like a ledger rather than a wall of cards:
// what is waiting on someone sits behind one button on the title line (a badge counts it, the list
// opens on a press); then the counts (weight held, vaults, drawers, bars, owners), bars by owner
// beside gold against silver, and twelve months of net flow beside funds against companies — two
// rows, little scrolling, the figures on hover. Everything on it is CURRENT
// inventory or CONFIRMED movement — drafts never reach this screen, which is what lets it be read
// as a statement of what is in the building right now.
//
// Chart colours are metal colours, not brand colours: gold is gold and silver is silver in either
// theme, because that is what the reader is looking for.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useT } from '../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { useCan } from '../../../platform/rbac/Can';
import {
  useGoldAttention,
  useGoldDashboardCharts,
  useGoldDashboardStats,
} from '../api/gold-queries';
import { metalLabel } from '../components/gold-labels';
import {
  IngotIcon,
  METAL,
  MetalDonut,
  MetalSwitch,
  OwnerBars,
  type MetalFocus,
} from '../components/DashboardCharts';
import { StatIcon, type StatIconKind } from '../components/StatIcons';
import { fmtDigits, fmtKilos, fmtNumber, fmtWeightValue } from '../lib/gold-format';
import { formatDate } from '../../../shared/lib/format';

// Funds and companies in two metal tones, bronze and pale gold, rather than off-palette hues.
const OWNER_COLOURS = ['#a8752a', '#e6cf8a'];
/** How many owners the bar chart shows before the picker is used. */
const DEFAULT_OWNERS = 8;

/** A chart tick, «12K», in the reader's digits. */
const compact = (value: number): string => {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1e6) return fmtDigits(`${(n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 1)}M`);
  if (Math.abs(n) >= 1e3) return fmtDigits(`${(n / 1e3).toFixed(n % 1e3 === 0 ? 0 : 1)}K`);
  return fmtDigits(String(n));
};

/** A section's name on a ruled line, with its tool (if any) at the far end. No card, no shadow. */
const SectionTitle = ({
  id,
  children,
  actions,
}: {
  id: string;
  children: ReactNode;
  actions?: ReactNode;
}): JSX.Element => (
  <div className="mb-4 flex min-h-[3.5rem] items-center justify-between gap-4 border-b border-slate-900/80 pb-2 dark:border-amber-200/20">
    <h2 id={id} className="text-sm font-bold text-slate-900 dark:text-slate-100">
      {children}
    </h2>
    {actions}
  </div>
);

/** The company picker remembers what you last looked at, as gold's dashboard did. */
const OWNERS_KEY = 'ecms.gold.dashboard.companies';

/**
 * `null` means the picker was never touched, and is NOT the same as `[]`. The old dashboard kept the
 * two apart (`selCo || top8`): untouched, the picker shows the default eight ticked; cleared with
 * «مسح التحديد», it goes back to its placeholder with nothing ticked — while the chart, either way,
 * falls back to the default eight.
 */
const readOwners = (): string[] | null => {
  try {
    const raw = window.localStorage.getItem(OWNERS_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : null;
  } catch {
    // Private mode, or a stale value someone hand-edited. A dashboard that cannot remember works.
    return null;
  }
};

const writeOwners = (value: string[]): void => {
  try {
    window.localStorage.setItem(OWNERS_KEY, JSON.stringify(value));
  } catch {
    /* not remembering is not an error worth showing anyone */
  }
};

/**
 * Click a legend entry to hide that series — the gold dashboard's own affordance, and the only way
 * to read a chart where one metal dwarfs the other.
 */
const useHiddenSeries = (): {
  hidden: string[];
  toggle: (entry: { dataKey?: unknown; value?: unknown }) => void;
  legendLabel: (value: string) => JSX.Element;
} => {
  const [hidden, setHidden] = useState<string[]>([]);
  const toggle = (entry: { dataKey?: unknown; value?: unknown }): void => {
    const key = String(entry.dataKey ?? entry.value ?? '');
    if (key === '') return;
    setHidden((current) =>
      current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
    );
  };
  const legendLabel = (value: string): JSX.Element => (
    <span
      className={`mx-1.5 cursor-pointer ${
        hidden.includes(value)
          ? 'text-slate-400 dark:text-slate-500'
          : 'text-slate-700 dark:text-slate-200'
      }`}
    >
      {value}
    </span>
  );
  return { hidden, toggle, legendLabel };
};

/** The flow chart's hover card: the month, then each metal's net in kilos, in text inks. */
const FlowTooltip = ({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
  unit: (v: number) => string;
}): JSX.Element | null => {
  if (active !== true || payload === undefined || payload.length === 0) return null;
  return (
    <div className="min-w-40 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-amber-500/20 dark:bg-slate-950">
      <p className="mb-1 font-bold text-slate-900 dark:text-amber-100">{label}</p>
      {payload.map((row) => (
        <p key={row.name} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            <span className="h-2 w-2 rounded-full" style={{ background: row.color }} />
            {row.name}
          </span>
          <span className="tabular-nums text-slate-900 dark:text-slate-100">
            {unit(row.value ?? 0)}
          </span>
        </p>
      ))}
    </div>
  );
};

/** One kind of open work in the attention menu. */
interface AttentionItem {
  key: string;
  icon: StatIconKind;
  label: string;
  hint: string;
  to: string;
  count: number;
}

/**
 * «يحتاج انتباهك» as one button on the title line: a badge counts everything waiting, and pressing
 * it opens the list — each kind of open work with its icon, its count and the way to it.
 */
const AttentionMenu = ({
  label,
  total,
  tiles,
}: {
  label: string;
  total: number;
  tiles: AttentionItem[];
}): JSX.Element => {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          setOpen((v) => !v);
        }}
        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-amber-400 ${
          total > 0
            ? 'border-amber-500/50 bg-amber-500/10 text-slate-900 hover:bg-amber-500/15 dark:text-amber-100'
            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {label}
        <span
          className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums ${
            total > 0
              ? 'bg-amber-600 text-white'
              : 'bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          {fmtNumber(total)}
        </span>
      </button>
      {/* Inward from the side the page header puts the button on: the start below `sm`, the end from
          there up. Capped for a phone narrower than the panel and the page's gutters. */}
      {open && (
        <ul className="absolute start-0 top-full z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl sm:end-0 sm:start-auto dark:border-amber-500/20 dark:bg-slate-950">
          {tiles.map((tile) => {
            const waiting = tile.count > 0;
            return (
              <li key={tile.key}>
                <Link
                  to={tile.to}
                  onClick={() => {
                    setOpen(false);
                  }}
                  className="group flex items-center gap-3 rounded-lg px-3 py-2.5 outline-none hover:bg-amber-500/10 focus-visible:bg-amber-500/10"
                >
                  <span className={waiting ? '' : 'opacity-50 grayscale'}>
                    <StatIcon kind={tile.icon} size={34} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-sm font-semibold ${
                        waiting
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {tile.label}
                    </span>
                    <span
                      className={`block text-xs ${
                        waiting
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {tile.hint}
                    </span>
                  </span>
                  <span
                    className={`text-xl font-extrabold tabular-nums ${
                      waiting
                        ? 'text-slate-900 dark:text-slate-50'
                        : 'text-slate-300 dark:text-slate-500'
                    }`}
                  >
                    {fmtNumber(tile.count)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export const GoldDashboardPage = (): JSX.Element => {
  const t = useT();
  const stats = useGoldDashboardStats();
  const charts = useGoldDashboardCharts();
  const can = useCan();
  const attention = useGoldAttention({
    receiving: can('goldReceiving.view'),
    delivery: can('goldDelivery.view'),
    transfers: can('goldTransfer.view'),
    keys: can('goldKey.view'),
  });
  const [pickedOwners, setPickedOwners] = useState<string[] | null>(readOwners);
  // Which metal the owners' bars and the metal dial are reading — one switch drives both.
  const [metalFocus, setMetalFocus] = useState<MetalFocus>('all');
  const flowLegend = useHiddenSeries();
  useEffect(() => {
    // Nothing is stored until the picker is used, as before — so an untouched picker keeps
    // following the top eight as owners come and go.
    if (pickedOwners !== null) writeOwners(pickedOwners);
  }, [pickedOwners]);

  const byCompany = charts.data?.barsByCompany ?? [];
  const ownerOptions = byCompany.map((row) => ({ value: row.companyId, label: row.name }));
  const defaultOwnerIds = byCompany.slice(0, DEFAULT_OWNERS).map((row) => row.companyId);
  const shownOwnerIds =
    pickedOwners !== null && pickedOwners.length > 0 ? pickedOwners : defaultOwnerIds;

  const goldLabel = metalLabel(t, 'gold');
  const silverLabel = metalLabel(t, 'silver');

  const ownerRows = byCompany
    .filter((row) => shownOwnerIds.includes(row.companyId))
    .map((row) => ({ id: row.companyId, name: row.name, gold: row.gold, silver: row.silver }));

  const ownerType = charts.data?.ownerTypeWeight ?? {};
  const ownerParts = [
    {
      key: 'fund',
      label: t('gold.dashboard.funds'),
      value: ownerType.fund ?? 0,
      colour: OWNER_COLOURS[0] ?? '#a8752a',
    },
    {
      key: 'corporate',
      label: t('gold.dashboard.corporates'),
      value: (ownerType.company ?? 0) + (ownerType.institution ?? 0),
      colour: OWNER_COLOURS[1] ?? '#e6cf8a',
    },
  ].filter((part) => part.value > 0);

  // Twelve months, ending this month — net (in − out) per metal, in kilos.
  const flow = useMemo(() => {
    const inMap = new Map<string, number>();
    const outMap = new Map<string, number>();
    for (const row of charts.data?.inFlow ?? []) {
      inMap.set(`${String(row.year)}-${String(row.month)}-${row.metal}`, row.weight);
    }
    for (const row of charts.data?.outFlow ?? []) {
      outMap.set(`${String(row.year)}-${String(row.month)}-${row.metal}`, row.weight);
    }
    const now = new Date();
    const months: Record<string, string | number>[] = [];
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${String(d.getFullYear())}-${String(d.getMonth() + 1)}`;
      const net = (metal: string): number =>
        Number(
          (
            ((inMap.get(`${key}-${metal}`) ?? 0) - (outMap.get(`${key}-${metal}`) ?? 0)) /
            1000
          ).toFixed(2),
        );
      months.push({
        // A month NAME only — no digit — through the shared helper like every other date.
        name: formatDate(d, 'ar', { month: 'short' }),
        [goldLabel]: net('gold'),
        [silverLabel]: net('silver'),
      });
    }
    return months;
  }, [charts.data, goldLabel, silverLabel]);

  if (stats.isLoading || charts.isLoading) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }

  // Same reason as the vault board: every read here is `data?.x ?? 0`, so a failed request drew a
  // dashboard of zeroes — the most confident possible statement about a vault, made from nothing.
  if (stats.isError || charts.isError) {
    const failed = stats.isError ? stats : charts;
    return (
      <PageContainer>
        <ErrorState
          error={failed.error}
          onRetry={() => {
            void stats.refetch();
            void charts.refetch();
          }}
        />
      </PageContainer>
    );
  }

  const grams = (value: number | undefined): string =>
    t('gold.common.grams', { value: fmtWeightValue(value) });
  const kilos = (value: number | undefined): string =>
    t('gold.common.kilos', { value: fmtKilos(value) });

  const goldW = stats.data?.goldWeight ?? 0;
  const silverW = stats.data?.silverWeight ?? 0;

  const attentionTiles = [
    {
      key: 'receipts',
      icon: 'receipt' as StatIconKind,
      count: attention.draftReceipts,
      label: t('gold.dashboard.draftReceipts'),
      to: '/gold/receiving?status=draft',
    },
    {
      key: 'deliveries',
      icon: 'delivery' as StatIconKind,
      count: attention.draftDeliveries,
      label: t('gold.dashboard.draftDeliveries'),
      to: '/gold/delivery?status=draft',
    },
    {
      key: 'transfers',
      icon: 'transfer' as StatIconKind,
      count: attention.draftTransfers,
      label: t('gold.dashboard.draftTransfers'),
      to: '/gold/transfers?status=draft',
    },
    {
      key: 'keys',
      icon: 'key' as StatIconKind,
      count: attention.keysOut,
      label: t('gold.dashboard.keysOut'),
      to: '/gold/keys',
    },
  ].filter((tile) => tile.count !== null);

  const waitingTotal = attentionTiles.reduce((sum, tile) => sum + (tile.count ?? 0), 0);

  return (
    <PageContainer>
      <PageHeader
        title={t('gold.nav.dashboard')}
        actions={
          attentionTiles.length > 0 ? (
            <AttentionMenu
              label={t('gold.dashboard.attention')}
              total={waitingTotal}
              tiles={attentionTiles.map((tile) => ({
                key: tile.key,
                icon: tile.icon,
                label: tile.label,
                to: tile.to,
                count: tile.count ?? 0,
                hint:
                  (tile.count ?? 0) > 0
                    ? t('gold.dashboard.attentionOpen')
                    : t('gold.dashboard.attentionClear'),
              }))}
            />
          ) : undefined
        }
      />

      <div className="space-y-10">
        {/* The counts, each the way to its list: the weight held first, then what holds it. */}
        <nav className="grid grid-cols-2 border-y border-slate-200 dark:border-slate-800 sm:grid-cols-3 lg:grid-cols-5">
          {[
            {
              label: t('gold.dashboard.totalWeight'),
              value: grams(stats.data?.totalWeight),
              hint: kilos(stats.data?.totalWeight),
              to: '/gold/bars',
              icon: 'total' as StatIconKind,
            },
            {
              label: t('gold.dashboard.vaults'),
              value: fmtNumber(stats.data?.totalVaults),
              to: '/gold/vaults',
              icon: 'vault' as StatIconKind,
            },
            {
              label: t('gold.dashboard.drawers'),
              value: fmtNumber(stats.data?.totalDrawers),
              to: '/gold/vaults',
              icon: 'drawer' as StatIconKind,
            },
            {
              label: t('gold.dashboard.bars'),
              value: fmtNumber(stats.data?.totalBars),
              to: '/gold/bars',
              icon: 'bars' as StatIconKind,
            },
            {
              label: t('gold.dashboard.companies'),
              value: fmtNumber(stats.data?.totalCompanies),
              to: '/gold/companies',
              icon: 'companies' as StatIconKind,
            },
          ].map((count) => (
            <Link
              key={count.label}
              to={count.to}
              className="group flex min-w-0 items-center gap-3 px-2 py-4 outline-none transition-colors hover:text-amber-700 focus-visible:bg-amber-500/10 dark:hover:text-amber-300"
            >
              <StatIcon kind={count.icon} size={38} />
              {/* The figure on its own line, never wrapped; its name and any hint beneath it. */}
              <span className="min-w-0">
                <span className="block whitespace-nowrap text-2xl font-extrabold leading-tight tabular-nums text-slate-900 group-hover:text-inherit dark:text-slate-50">
                  {count.value}
                </span>
                <span className="block truncate text-xs text-slate-500 group-hover:text-inherit dark:text-slate-400">
                  {count.label}
                  {count.hint !== undefined && (
                    <span className="tabular-nums"> · {count.hint}</span>
                  )}
                </span>
              </span>
            </Link>
          ))}
        </nav>

        {/* Who holds what, and gold against silver — one metal switch drives both. */}
        <div className="grid gap-10 lg:grid-cols-3">
          <section aria-labelledby="gold-by-company" className="lg:col-span-2">
            <SectionTitle
              id="gold-by-company"
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <MetalSwitch
                    focus={metalFocus}
                    onChange={setMetalFocus}
                    allLabel={t('gold.common.allMetals')}
                    goldLabel={goldLabel}
                    silverLabel={silverLabel}
                  />
                  <MultiSelect
                    label={t('gold.dashboard.pickCompanies')}
                    options={ownerOptions}
                    // `?? default`, not `shownOwnerIds`: a picker cleared on purpose shows its
                    // placeholder, as the old one did, rather than re-ticking eight owners nobody chose.
                    value={pickedOwners ?? defaultOwnerIds}
                    onChange={setPickedOwners}
                  />
                </div>
              }
            >
              {t('gold.dashboard.byCompany')}
            </SectionTitle>
            <OwnerBars
              rows={ownerRows}
              focus={metalFocus}
              goldLabel={goldLabel}
              silverLabel={silverLabel}
              format={kilos}
              axisFormat={(g) => compact(Math.round(g / 1000))}
              empty={t('gold.dashboard.empty')}
            />
          </section>

          <section aria-labelledby="gold-by-metal" className="flex flex-col">
            <SectionTitle id="gold-by-metal">{t('gold.dashboard.byMetal')}</SectionTitle>
            {/* Centred against the bar graph beside it, not hung from the top. */}
            <div className="grid flex-1 place-items-center">
              <MetalDonut
                parts={[
                  {
                    key: 'gold',
                    label: goldLabel,
                    value: goldW,
                    colour: METAL.gold,
                    icon: <IngotIcon metal="gold" width={14} />,
                  },
                  {
                    key: 'silver',
                    label: silverLabel,
                    value: silverW,
                    colour: METAL.silver,
                    icon: <IngotIcon metal="silver" width={14} />,
                  },
                ]}
                focus={metalFocus === 'all' ? undefined : metalFocus}
                format={grams}
                empty={t('gold.dashboard.empty')}
              />
            </div>
          </section>
        </div>

        <div className="grid gap-10 lg:grid-cols-3">
          <section aria-labelledby="gold-flow" className="lg:col-span-2">
            <SectionTitle id="gold-flow">{t('gold.dashboard.monthlyFlow')}</SectionTitle>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart
                data={flow}
                margin={{ top: 8, right: 4, left: 4, bottom: 4 }}
                barGap={2}
                barCategoryGap="30%"
              >
                <CartesianGrid
                  vertical={false}
                  strokeWidth={1}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  stroke="currentColor"
                />
                <ReferenceLine
                  y={0}
                  className="stroke-slate-400 dark:stroke-slate-600"
                  stroke="currentColor"
                />
                <XAxis
                  dataKey="name"
                  interval={0}
                  height={32}
                  tickLine={false}
                  axisLine={false}
                  fontSize={10}
                />
                <YAxis
                  width={44}
                  tickMargin={6}
                  tickFormatter={compact}
                  tickLine={false}
                  axisLine={false}
                  fontSize={10}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(207, 159, 56, 0.08)' }}
                  content={<FlowTooltip unit={(v) => t('gold.common.kilos', { value: v })} />}
                />
                <Legend
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                  onClick={flowLegend.toggle}
                  formatter={flowLegend.legendLabel}
                />
                {/* The months before this one step back; this month is drawn in full. */}
                {(
                  [
                    [goldLabel, METAL.gold],
                    [silverLabel, METAL.silver],
                  ] as const
                ).map(([key, colour]) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    fill={colour}
                    maxBarSize={12}
                    radius={[4, 4, 0, 0]}
                    hide={flowLegend.hidden.includes(key)}
                  >
                    {flow.map((month, i) => (
                      <Cell
                        key={String(month.name)}
                        fill={colour}
                        fillOpacity={i === flow.length - 1 ? 1 : 0.55}
                      />
                    ))}
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </section>

          <section aria-labelledby="gold-by-owner-type" className="flex flex-col">
            <SectionTitle id="gold-by-owner-type">{t('gold.dashboard.byOwnerType')}</SectionTitle>
            <div className="grid flex-1 place-items-center">
              <MetalDonut parts={ownerParts} format={kilos} empty={t('gold.dashboard.empty')} />
            </div>
          </section>
        </div>
      </div>
    </PageContainer>
  );
};
