// «الشحنات المسلَّمة في آخر ١٤ يومًا» — one column a day, today's in the brand colour and the rest
// quiet: it is today against the days before it. Only the highest, the lowest and today carry their
// number; every day says its own under the pointer or the arrow keys, and the table a screen reader
// is given says them all.
//
// Drawn left to right inside the Arabic page, oldest first, as the ATM report's charts are.
import { useState, type KeyboardEvent } from 'react';
import { type ExecutiveShipmentTrendDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { cn } from '../../../shared/lib/cn';
import { formatDate, formatNumber } from '../../../shared/lib/format';

type Days = NonNullable<ExecutiveShipmentTrendDto['days']>;

export interface TrendColumn {
  day: string;
  value: number;
  labelled: boolean;
}

/** Pure: each day's count — one branch's, or everything's — and which of them are written out. */
export const trendColumns = (days: Days, branchId: string): TrendColumn[] => {
  const values = days.map(({ day, byBranch }) => ({
    day,
    value: byBranch
      .filter((row) => branchId === '' || row.branchId === branchId)
      .reduce((sum, row) => sum + row.value, 0),
  }));
  const counts = values.map((column) => column.value);
  const highest = counts.indexOf(Math.max(...counts));
  const lowest = counts.indexOf(Math.min(...counts));
  return values.map((column, i) => ({
    ...column,
    labelled: i === values.length - 1 || i === highest || i === lowest,
  }));
};

export const ShipmentTrendChart = ({
  days,
  branchId,
}: {
  days: Days;
  branchId: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const dir = useAppSelector((state) => state.locale.dir);
  const [active, setActive] = useState<number | null>(null);
  const columns = trendColumns(days, branchId);
  const top = Math.max(1, ...columns.map((column) => column.value));
  const last = columns.length - 1;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const from = active ?? last;
    const to =
      event.key === 'ArrowRight'
        ? Math.min(last, from + 1)
        : event.key === 'ArrowLeft'
          ? Math.max(0, from - 1)
          : null;
    if (to === null) return;
    event.preventDefault();
    setActive(to);
  };

  const said = (column: TrendColumn): string =>
    `${formatDate(column.day, locale, { weekday: 'long', day: 'numeric', month: 'long' })}: ${formatNumber(column.value, locale)}`;
  const shown = active === null ? undefined : columns[active];

  return (
    <div>
      <p
        aria-live="polite"
        dir={dir}
        className="mb-2 h-5 text-center text-sm text-slate-600 dark:text-slate-300"
      >
        {shown === undefined ? '' : said(shown)}
      </p>
      <div
        dir="ltr"
        role="group"
        tabIndex={0}
        aria-label={t('executive.trend.title', { days: days.length })}
        onKeyDown={onKeyDown}
        onFocus={() => setActive((current) => current ?? last)}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="flex h-44 items-end rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40"
      >
        {columns.map((column, i) => (
          <div
            key={column.day}
            data-trend-day={column.day}
            data-trend-value={column.value}
            aria-hidden="true"
            onMouseEnter={() => setActive(i)}
            className={cn(
              'flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-t px-px',
              active === i && 'bg-slate-100 dark:bg-slate-800/70',
            )}
          >
            <span className="mb-1 text-xs font-medium tabular-nums text-slate-700 dark:text-slate-200">
              {column.labelled ? formatNumber(column.value, locale) : ''}
            </span>
            <span
              className={cn(
                'block w-full max-w-6 rounded-t',
                i === last ? 'bg-brand-600 dark:bg-brand-400' : 'bg-slate-300 dark:bg-slate-600',
              )}
              // The height is the figure itself; the head keeps room for its number.
              style={{ height: `${String((column.value / top) * 84)}%` }}
            />
          </div>
        ))}
      </div>
      <div
        dir="ltr"
        aria-hidden="true"
        className="flex border-t border-slate-300 pt-1.5 dark:border-slate-600"
      >
        {columns.map((column, i) => (
          <span
            key={column.day}
            className={cn(
              'min-w-0 flex-1 text-center text-xs tabular-nums',
              i === last
                ? 'font-semibold text-slate-900 dark:text-white'
                : 'text-slate-500 dark:text-slate-400',
            )}
          >
            {formatDate(column.day, locale, { day: 'numeric' })}
          </span>
        ))}
      </div>
      <ul className="sr-only">
        {columns.map((column) => (
          <li key={column.day}>{said(column)}</li>
        ))}
      </ul>
    </div>
  );
};
