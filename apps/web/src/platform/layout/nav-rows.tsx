// The navigation ROWS both shells share. A page row is a page row whether it sits in the
// launchpad's single column or in the rail's module panel, so the row language — monochrome
// states, the live count, the pin affordance, and the dynamic stages a module may publish
// (RW16) — lives here once and is imported by each shell rather than copied into it.
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { type Locale, type MyApplicationDto } from '@ecms/contracts';
import { useAppSelector } from '../../store';
import { useT } from '../localization/useT';
import { cn } from '../../shared/lib/cn';
import { localized } from '../../shared/lib/format';
import { useReaderNumeral } from '../../shared/lib/figure-scope';
import { AlertIcon, ChevronIcon, FileIcon, InboxIcon, StarIcon } from '../../shared/ui/icons';
import { Spinner } from '../../shared/ui/Spinner';
import { resolveNavIcon } from '../navigation/app-icon';
import { useNavPrefs } from '../navigation/NavPrefs';
import { requiresExactMatch, type NavSection } from '../navigation/nav-model';
import {
  navChildrenProviderFor,
  type NavChild,
  type NavChildrenProvider,
} from '../navigation/nav-children';

// Monochrome: transparent by default, a whisper of tint on hover, and the active row a soft
// neutral tint + darker text. The eye finds "where am I" by weight, not by color.
export const rowClass = ({ isActive }: { isActive: boolean }): string =>
  cn(
    'group/item flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] leading-5 transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40',
    isActive
      ? 'bg-slate-900/[0.06] font-medium text-slate-900 dark:bg-white/[0.08] dark:text-slate-100'
      : 'font-normal text-slate-600 hover:bg-slate-900/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100',
  );

/**
 * A live queue count as a plain right-aligned number — quieter than any badge. Zero is silence.
 * In the reader's digits («الأرقام»): «99+» / «٩٩+».
 */
export const Count = ({ count, active }: { count: number | null; active: boolean }): JSX.Element | null => {
  const numeral = useReaderNumeral();
  if (count === null || count === 0) return null;
  return (
    <span
      className={cn(
        'shrink-0 text-[11px] tabular-nums',
        active ? 'text-slate-500 dark:text-slate-400' : 'text-slate-400 dark:text-slate-500',
      )}
    >
      {count > 99 ? `${numeral(99)}+` : numeral(count)}
    </span>
  );
};

/** A dynamic stage under its family app (RW16) — its own route, its own live count. */
export const ChildRow = ({
  child,
  onNavigate,
  end = false,
}: {
  child: NavChild;
  onNavigate?: (() => void) | undefined;
  end?: boolean;
}): JSX.Element => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <NavLink to={child.route} onClick={onNavigate} end={end} className={rowClass}>
      {({ isActive }) => (
        <>
          <span className="ms-[26px] min-w-0 flex-1 truncate">{localized(child.label, locale)}</span>
          <Count count={child.count} active={isActive} />
        </>
      )}
    </NavLink>
  );
};

export const AppRow = ({
  app,
  onNavigate,
  count = null,
  showPinAtRest = true,
  end = false,
}: {
  app: MyApplicationDto;
  onNavigate?: (() => void) | undefined;
  /** Live queue count published by the module's nav provider, if it has one (RW16). */
  count?: number | null;
  /** False inside the Pinned section, where a filled star on every row states the obvious. */
  showPinAtRest?: boolean;
  /** Exact-match highlighting — set when another row lives under this row's route. */
  end?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { isPinned, togglePin } = useNavPrefs();
  const Icon = resolveNavIcon(app.icon, FileIcon);
  const pinned = isPinned(app.id);
  return (
    <NavLink to={app.route} onClick={onNavigate} end={end} className={rowClass}>
      {({ isActive }) => (
        <>
          <Icon
            className={cn(
              'h-4 w-4 shrink-0',
              isActive ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500',
            )}
          />
          <span className="min-w-0 flex-1 truncate">{localized(app.name, locale)}</span>
          <Count count={count} active={isActive} />
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              togglePin(app.id);
            }}
            aria-label={t(pinned ? 'nav.unpin' : 'nav.pin')}
            className={cn(
              'grid h-5 w-5 shrink-0 place-items-center rounded transition-colors',
              'text-slate-300 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-300',
              pinned && showPinAtRest
                ? 'opacity-100'
                : 'opacity-0 focus:opacity-100 group-hover/item:opacity-100',
            )}
          >
            <StarIcon className={cn('h-3.5 w-3.5', pinned && 'fill-current')} />
          </button>
        </>
      )}
    </NavLink>
  );
};

/**
 * An app whose module publishes dynamic children for its route (RW16). A provider is a hook, so
 * it lives in its OWN component that always calls it — never behind a condition.
 */
export const DynamicAppRow = ({
  app,
  provider,
  onNavigate,
  end,
}: {
  app: MyApplicationDto;
  provider: NavChildrenProvider;
  onNavigate?: (() => void) | undefined;
  end: boolean;
}): JSX.Element => {
  const { count, children } = provider();
  // A family app whose stages live under its own route must match exactly, or it stays lit
  // while the user is inside one of its stages.
  const childRoutes = children.map((c) => c.route);
  return (
    <li>
      <AppRow app={app} onNavigate={onNavigate} count={count} end={end || children.length > 0} />
      {children.length > 0 && (
        <ul className="space-y-px">
          {children.map((c) => (
            <li key={c.key}>
              <ChildRow
                child={c}
                onNavigate={onNavigate}
                end={requiresExactMatch(c.route, childRoutes)}
              />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

/** Picks the dynamic or the plain row. The choice is stable for a given app, so hooks are too. */
export const AppWithChildren = ({
  app,
  onNavigate,
  end,
}: {
  app: MyApplicationDto;
  onNavigate?: (() => void) | undefined;
  end: boolean;
}): JSX.Element => {
  const provider = navChildrenProviderFor(app.route);
  if (provider === undefined) {
    return (
      <li>
        <AppRow app={app} onNavigate={onNavigate} end={end} />
      </li>
    );
  }
  return <DynamicAppRow app={app} provider={provider} onNavigate={onNavigate} end={end} />;
};

/** The frame the column keeps while it is loading, failed, or empty — one width, no jumping. */
/**
 * How wide the navigation column is: the icon strip's (an unpinned desktop, floating-nav.ts), the
 * launchpad panel's, or the rail beside its module panel (56 + 224px). The loading, error and
 * empty states take the width the loaded column will have, or the page would jump when it loads.
 */
export type ColumnWidth = 'strip' | 'column' | 'rail';
const COLUMN_WIDTH: Record<ColumnWidth, string> = {
  strip: 'w-14',
  column: 'w-60',
  rail: 'w-[17.5rem]',
};

/** The column while the menu is loading, failed or empty. */
export const StateShell = ({
  children,
  width = 'column',
}: {
  children: JSX.Element;
  width?: ColumnWidth;
}): JSX.Element => (
  <div
    className={cn(
      'flex shrink-0 flex-col border-e border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900',
      COLUMN_WIDTH[width],
    )}
  >
    <div className="flex flex-1 items-center justify-center overflow-y-auto">{children}</div>
  </div>
);

// The same three states at the strip's width: one icon each, with its words in a tooltip and for
// screen readers. A sentence does not fit in 56px.

export const SlimLoading = (): JSX.Element => {
  const t = useT();
  return (
    <span role="status" aria-label={t('common.loading')} title={t('common.loading')}>
      <Spinner className="h-5 w-5 text-brand-600" />
    </span>
  );
};

export const SlimError = ({ onRetry }: { onRetry: () => void }): JSX.Element => {
  const t = useT();
  const label = `${t('common.error.title')} — ${t('common.retry')}`;
  return (
    <button
      type="button"
      onClick={onRetry}
      aria-label={label}
      title={label}
      className="grid h-10 w-10 place-items-center rounded-lg text-red-400 transition-colors hover:bg-slate-900/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40 dark:hover:bg-white/[0.05]"
    >
      <AlertIcon className="h-5 w-5" />
    </button>
  );
};

export const SlimEmpty = ({ label }: { label: string }): JSX.Element => (
  <span role="status" aria-label={label} title={label}>
    <InboxIcon className="h-6 w-6 text-slate-300 dark:text-slate-600" />
  </span>
);

/**
 * A collapsible group of pages inside a module.
 *
 * Open by default: a heading that hides its rows on first sight would make the sidebar shorter and
 * the pages harder to find, which is the opposite of why sections exist. The open/closed state is
 * remembered per section for the session, so a user who folds a group away keeps it folded while
 * they work — and a group holding the page they are ON is never rendered closed, because a
 * collapsed heading must never be the reason somebody cannot see where they are.
 */
export const NavSectionGroup = ({
  section,
  allRoutes,
  onNavigate,
}: {
  section: NavSection;
  allRoutes: string[];
  onNavigate?: (() => void) | undefined;
}): JSX.Element => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { pathname } = useLocation();
  const holdsCurrent = section.apps.some(
    (a) => pathname === a.route || pathname.startsWith(`${a.route}/`),
  );
  const [open, setOpen] = useState(true);
  const expanded = open || holdsCurrent;
  const label = localized(section.name, locale);

  return (
    <section className="mt-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={expanded}
        className="flex h-7 w-full items-center gap-1 rounded-md px-2 text-[11px] font-medium uppercase tracking-[0.07em] text-slate-400 transition-colors hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
      >
        <ChevronIcon
          className={cn(
            'h-3 w-3 shrink-0 transition-transform',
            expanded ? '' : '-rotate-90 rtl:rotate-90',
          )}
        />
        <span className="truncate">{label}</span>
      </button>
      {expanded && (
        <ul className="mt-0.5 space-y-px">
          {section.apps.map((a) => (
            <AppWithChildren
              key={a.id}
              app={a}
              onNavigate={onNavigate}
              end={requiresExactMatch(a.route, allRoutes)}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
