// Horizontal bars, one per name, each carrying its own figure — so nothing has to be read off an
// axis. `marker` draws the company's average as a line across a bar's track, named in the legend.
import { type CompanyFigureLevel } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { cn } from '../../../shared/lib/cn';
import { LevelChip } from './LevelMark';

export interface BarRow {
  key: string;
  label: string;
  /** The bar's length, 0–100 of its track; null where `text` says why there is no figure. */
  width: number | null;
  text: string;
  level: CompanyFigureLevel | null;
  /** Where the average stands on this bar's track, 0–100. */
  marker?: number | null;
  markerText?: string;
}

const within = (share: number): number => Math.min(100, Math.max(0, share));

export const BranchBars = ({
  rows,
  markerLabel,
}: {
  rows: readonly BarRow[];
  markerLabel?: string;
}): JSX.Element => {
  const t = useT();
  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
        {t('executive.bars.empty')}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <ul className="space-y-4">
        {rows.map((row) => (
          <li key={row.key} data-bar={row.key}>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-slate-600 dark:text-slate-300">{row.label}</span>
              <span
                className={cn(
                  'shrink-0 tabular-nums',
                  row.width === null
                    ? 'text-slate-500 dark:text-slate-400'
                    : 'font-medium text-slate-900 dark:text-white',
                )}
              >
                {row.level === 'warn' || row.level === 'critical' ? (
                  <LevelChip level={row.level}>{row.text}</LevelChip>
                ) : (
                  row.text
                )}
              </span>
            </div>
            {row.width !== null && (
              <div
                className="relative h-2 rounded-full bg-slate-100 dark:bg-slate-800"
                title={
                  row.markerText === undefined
                    ? `${row.label}: ${row.text}`
                    : `${row.label}: ${row.text} — ${row.markerText}`
                }
              >
                <span
                  className="block h-full rounded-full bg-brand-600 dark:bg-brand-400"
                  // A width is the one thing a class cannot say: it is the figure itself.
                  style={{ width: `${String(within(row.width))}%` }}
                />
                {row.marker !== undefined && row.marker !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute -inset-y-1 w-0.5 rounded bg-slate-900 ring-1 ring-white dark:bg-white dark:ring-slate-900"
                    style={{ insetInlineStart: `${String(within(row.marker))}%` }}
                  />
                )}
              </div>
            )}
            {row.markerText !== undefined && <span className="sr-only">{row.markerText}</span>}
          </li>
        ))}
      </ul>
      {markerLabel !== undefined && rows.some((row) => (row.marker ?? null) !== null) && (
        <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span aria-hidden="true" className="h-3.5 w-0.5 rounded bg-slate-900 dark:bg-white" />
          {markerLabel}
        </p>
      )}
    </div>
  );
};
