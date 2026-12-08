// The gold dashboard's counter card — the old `StatCard` from `pages/Dashboard.jsx`, carried across.
//
// WHY NOT THE SHARED KIT. The port first drew the seven counters through `StatStrip`, a hairline-
// divided band sized for the head of a list. That cost the dashboard three things the old row had:
// an icon on every counter, a second small line under the weights (the same weight in kilos), and
// widths that follow the content — four compact counts beside three wide weight cards, wrapping as
// one row. In a fixed four-column grid the seven cells sat 4 + 3 and the empty eighth cell let the
// band's background through as a bare navy block. The shared `StatCard` has no `hint` line and no
// compact size either, and both are platform components other modules rely on, so the old card is
// rebuilt here, for this module only.
//
// It sits on the shared `Card`, whose `shadow-card` is what the gold theme turns into the old
// `.glass` — so the card picks up the vault's glass without knowing the theme exists.
import { type ComponentType, type SVGProps } from 'react';
import { cn } from '../../../shared/lib/cn';
import { Card } from '../../../shared/ui/Card';

export type GoldStatIcon = ComponentType<SVGProps<SVGSVGElement>>;

export const GoldStatCard = ({
  icon: Icon,
  label,
  value,
  hint,
  compact = false,
  tone,
  figureFirst = false,
  className,
}: {
  icon: GoldStatIcon;
  label: string;
  value: string;
  /** The small line under the figure — the old card's `hint`, e.g. a gram figure's kilos. */
  hint?: string;
  /** The tighter card the old row used for plain counts (vaults, drawers, bars, owners). */
  compact?: boolean;
  /**
   * A colour for the icon and its tile, instead of the module's gold — the old keys screen tinted
   * each counter by meaning (handed over green, not handed over red, the total gold), at the old
   * card's `${tone}22` wash.
   */
  tone?: string;
  /** The keys screen's order: the figure on top and the label under it, not the other way round. */
  figureFirst?: boolean;
  /** Sizing inside the row's flex — the old cards were given their share of the row by the page. */
  className?: string;
}): JSX.Element => (
  <Card className={cn('flex items-center', compact ? 'gap-3 p-3' : 'gap-4 p-5', className)}>
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-xl',
        tone === undefined && 'bg-brand-400/10 text-brand-600 dark:text-brand-300',
        compact ? 'h-10 w-10' : 'h-12 w-12',
      )}
      style={tone === undefined ? undefined : { background: `${tone}22`, color: tone }}
    >
      <Icon className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
    </span>
    <div className={cn(figureFirst && 'flex flex-col-reverse')}>
      <p className={cn('text-xs text-slate-500 dark:text-slate-400', figureFirst && 'mt-1')}>
        {label}
      </p>
      <p
        className={cn(
          // Cairo, the old `font-display`: the figures were set in the same face as the titles.
          'whitespace-nowrap font-bold tabular-nums text-slate-900 [font-family:Cairo,Tajawal,sans-serif] dark:text-slate-50',
          compact ? 'text-lg' : 'text-2xl',
          figureFirst && 'leading-none',
        )}
      >
        {value}
      </p>
      {hint !== undefined && (
        <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">{hint}</p>
      )}
    </div>
  </Card>
);

// ─────────────────────────────────────────────────────────────────────────────
// The old counters' glyphs — lucide-react 0.408 (ISC licence), the set the old system imported:
// Vault, Boxes, Gem, Building2 and Scale on the dashboard; CheckCircle2, XCircle and KeyRound on
// the keys screen. Drawn inline because ECMS does not ship lucide, and they stay in this file
// because nothing outside the gold counters means them.
// ─────────────────────────────────────────────────────────────────────────────

const Glyph = ({ children, className, ...props }: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className ?? 'h-5 w-5'}
    {...props}
  >
    {children}
  </svg>
);

export const VaultGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
    <path d="m7.9 7.9 2.7 2.7" />
    <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
    <path d="m13.4 10.6 2.7-2.7" />
    <circle cx="7.5" cy="16.5" r=".5" fill="currentColor" />
    <path d="m7.9 16.1 2.7-2.7" />
    <circle cx="16.5" cy="16.5" r=".5" fill="currentColor" />
    <path d="m13.4 13.4 2.7 2.7" />
    <circle cx="12" cy="12" r="2" />
  </Glyph>
);

export const BoxesGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z" />
    <path d="m7 16.5-4.74-2.85" />
    <path d="m7 16.5 5-3" />
    <path d="M7 16.5v5.17" />
    <path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z" />
    <path d="m17 16.5-5-3" />
    <path d="m17 16.5 4.74-2.85" />
    <path d="M17 16.5v5.17" />
    <path d="M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8Z" />
    <path d="M12 8 7.26 5.15" />
    <path d="m12 8 4.74-2.85" />
    <path d="M12 13.5V8" />
  </Glyph>
);

export const GemGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="M6 3h12l4 6-10 13L2 9Z" />
    <path d="M11 3 8 9l4 13 4-13-3-6" />
    <path d="M2 9h20" />
  </Glyph>
);

export const BuildingGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
    <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
    <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
    <path d="M10 6h4" />
    <path d="M10 10h4" />
    <path d="M10 14h4" />
    <path d="M10 18h4" />
  </Glyph>
);

export const ScaleGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
    <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
    <path d="M7 21h10" />
    <path d="M12 3v18" />
    <path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
  </Glyph>
);

export const CheckCircleGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="m9 12 2 2 4-4" />
  </Glyph>
);

export const XCircleGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="m15 9-6 6" />
    <path d="m9 9 6 6" />
  </Glyph>
);

export const KeyRoundGlyph = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <Glyph {...props}>
    <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
    <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
  </Glyph>
);
