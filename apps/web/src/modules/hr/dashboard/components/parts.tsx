// What every panel of the HR home page is made of — the IT home page's own shapes.
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../../../../platform/localization/useT';
import { Card, CardBody, CardHeader } from '../../../../shared/ui/Card';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { cn } from '../../../../shared/lib/cn';

/** A card with its question as the title, and where it leads at its end. */
export const Panel = ({
  title,
  hint,
  action,
  className,
  children,
}: {
  title: string;
  hint?: string | undefined;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}): JSX.Element => (
  <Card className={cn('flex h-full min-w-0 flex-col', className)}>
    <CardHeader
      title={title}
      {...(hint === undefined ? {} : { description: hint })}
      {...(action === undefined ? {} : { actions: action })}
    />
    <CardBody className="min-w-0 flex-1">{children}</CardBody>
  </Card>
);

/** Rows on their way: the panel keeps its shape rather than collapsing and jumping back. */
const PendingRows = ({ rows }: { rows: number }): JSX.Element => (
  <div className="space-y-3">
    {Array.from({ length: rows }, (_, i) => (
      <Skeleton key={i} className="h-10 w-full" />
    ))}
  </div>
);

export interface PanelQuery<T> {
  data: T | undefined;
  isError: boolean;
  /** Failures so far: a read being tried again after one is still a failed one. */
  errorUpdateCount?: number;
  error: unknown;
  refetch: () => unknown;
}

/** The panel's body by the state of its query: waiting, failed (with a retry), or its rows. */
export const byState = <T,>(
  query: PanelQuery<T>,
  rows: (data: T) => ReactNode,
  pending = 5,
): ReactNode => {
  if (query.isError && query.data === undefined) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (query.data === undefined) return <PendingRows rows={pending} />;
  return rows(query.data);
};

export const LINK =
  'shrink-0 rounded text-sm font-medium text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 dark:text-brand-300';

/** A link at a panel's end. */
export const PanelLink = ({ to, children }: { to: string; children: string }): JSX.Element => (
  <Link to={to} className={LINK}>
    {children}
  </Link>
);

/** A count that opens its list. `label` is what it counts, for whoever hears it read out alone. */
export const FigureLink = ({
  to,
  label,
  className,
  children,
}: {
  to: string;
  label: string;
  className?: string;
  children: string;
}): JSX.Element => (
  <Link
    to={to}
    aria-label={`${label}: ${children}`}
    className={cn(
      'rounded tabular-nums underline-offset-4 hover:text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 dark:hover:text-brand-300',
      className,
    )}
  >
    {children}
  </Link>
);

export type DotTone = 'red' | 'amber' | 'brand' | 'slate';
const DOT: Record<DotTone, string> = {
  red: 'bg-red-500 dark:bg-red-400',
  amber: 'bg-amber-500 dark:bg-amber-400',
  brand: 'bg-brand-500 dark:bg-brand-400',
  slate: 'bg-slate-300 dark:bg-slate-600',
};

/** A thing to do: what it is, how many, and the way to it. */
export const TodoRow = ({
  label,
  hint,
  count,
  tone,
  to,
  open,
}: {
  label: string;
  hint: string;
  /** `null` while it is on its way, or where it could not be read (`hint` says which). */
  count: string | null;
  tone: DotTone;
  to: string;
  open: string;
}): JSX.Element => (
  <li className="flex items-center gap-3 py-2.5">
    <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', DOT[tone])} aria-hidden="true" />
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{label}</span>
      <span className="text-xs text-slate-500 dark:text-slate-400">{hint}</span>
    </span>
    <span className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
      {count ?? '—'}
    </span>
    <Link to={to} className={LINK} aria-label={`${open}: ${label}`}>
      {open}
    </Link>
  </li>
);

export const TODO_LIST = 'divide-y divide-slate-100 dark:divide-slate-800';

/** Under figures of which some could not be read. */
export const SomeMissing = ({ onRetry }: { onRetry: () => void }): JSX.Element => {
  const t = useT();
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
      {t('hrDashboard.someMissing')}
      <button type="button" onClick={onRetry} className={LINK}>
        {t('common.retry')}
      </button>
    </p>
  );
};

/** Nothing to list, said rather than left blank. */
export const Nothing = ({ children }: { children: string }): JSX.Element => (
  <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">{children}</p>
);
