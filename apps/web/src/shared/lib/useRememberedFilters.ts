// A screen remembers how you left it.
//
// An operator works one slice all morning — "open tickets, high priority, Maadi branch" — and every
// visit through the sidebar used to drop them back on the unfiltered list, so they set the same
// filters again. The sidebar links carry no query string, so arriving from one is always a bare
// URL, which is exactly the moment there is something to restore.
//
// WHAT IS REMEMBERED IS DECLARED, NOT INFERRED. Each screen passes the params it wants kept, and
// nothing else is written — not the whole query string minus a blocklist. The query vocabulary is
// not uniform enough for a blocklist to be safe: `code` names a vehicle on the registry and half a
// verification credential on the contract check; `kind` is a filter on the violations board and a
// TAB on the catalogs; `date` on the daily board is not a filter at all but what the board IS. A
// list per screen is more to write once, and the only version that cannot silently start
// remembering the wrong thing later.
//
// WHAT IS RESTORED IS DECLARED TOO. Storage outlives a release: a screen that stops declaring a
// name (the fleet dashboard stopped remembering its period, so every visit opens on «هذا الشهر»)
// would otherwise hand that name back once more from the string a browser stored before. A stored
// view is read through the same declaration before it is put back.
//
// Two rules keep this from becoming a bug:
//
//   • A URL THAT ALREADY SAYS SOMETHING WINS. Arriving with a query string — a shared link, a
//     bookmark, the back button — means the address bar is the intent, and replacing it with
//     yesterday's filters would break every link anyone sends. Restoring happens only on a bare
//     arrival, and REPLACES the history entry rather than pushing, so Back still leaves the screen
//     instead of bouncing between remembered and bare.
//
//   • `page` IS NEVER REMEMBERED. It is derived, not chosen: every screen's `patch()` already drops
//     it whenever a filter changes. Restoring page 7 of a list the reader has not seen since
//     yesterday would land them somewhere they never asked to be.
import { useEffect, useRef } from 'react';
import { useLocation, type useSearchParams } from 'react-router-dom';

/**
 * Storage is keyed by PATHNAME, so no screen can read another's filters and nobody has to invent a
 * unique name for eighty of them. A route carrying an id (`/interviews/stage/:stageId`) therefore
 * gets one entry per stage — which is right: those queues are different queues.
 *
 * `scope` splits one pathname further, and exists for exactly one shape: a screen whose TAB lives
 * in the query string. There, one URL serves several lists that share nothing — the spare-parts tab
 * and the software tab of `/it/software` filter different things by different names — so a single
 * entry per path would hand each tab the previous tab's filters. The tab itself is never stored; it
 * only says which drawer to open.
 *
 * Only for screens whose path is stable while they are open. A detail page filtering by an
 * unbounded id would grow an entry per record, and must not use this hook.
 */
const key = (pathname: string, scope: string): string =>
  scope === '' ? `ecms.filters.${pathname}` : `ecms.filters.${pathname}#${scope}`;

/** Same prefix the locale and theme preferences use — client-side, per browser, no server round trip. */
const read = (pathname: string, scope: string): string => {
  try {
    return window.localStorage.getItem(key(pathname, scope)) ?? '';
  } catch {
    // Private mode, or storage disabled. A screen that cannot remember still works.
    return '';
  }
};

const write = (pathname: string, scope: string, value: string): void => {
  try {
    window.localStorage.setItem(key(pathname, scope), value);
  } catch {
    /* not remembering is not an error worth showing anyone */
  }
};

/**
 * Which view a screen opens on. Three inputs, one precedence, and it is the whole decision:
 *
 *   the URL  >  the view this user left behind  >  the screen's own default
 *
 * @returns the query string to restore, or `''` to leave the URL alone.
 */
export const chooseInitialView = (current: string, saved: string, fallback: string): string => {
  // Arriving with a query string means the address bar is the intent.
  if (current !== '') return '';
  return saved !== '' ? saved : fallback;
};

/**
 * The part of a URL a screen has declared worth keeping — everything else dropped.
 *
 * Ordered by the DECLARATION rather than by the URL, so the same view produces the same string
 * however the page happened to write it, and a stored value stays comparable across visits.
 */
export const rememberedOnly = (sp: URLSearchParams, remembered: readonly string[]): string => {
  const kept = new URLSearchParams();
  for (const name of remembered) {
    for (const value of sp.getAll(name)) {
      if (value !== '') kept.append(name, value);
    }
  }
  return kept.toString();
};

/**
 * A stored view as it may be put back: only the names the screen declares TODAY. A browser keeps the
 * string it wrote under an older declaration (`period=lastMonth&type=x` from before the dashboard
 * stopped remembering its period); restoring it verbatim would bring the dropped name back once.
 */
export const declaredView = (saved: string, remembered: readonly string[]): string =>
  rememberedOnly(new URLSearchParams(saved), remembered);

/** What storage holds for this screen, through today's declaration — the hook's only read. */
const readDeclared = (pathname: string, scope: string, remembered: readonly string[]): string =>
  declaredView(read(pathname, scope), remembered);

/** What the hook knows when a render commits. */
export interface FilterPass {
  /** Has the restore decision already been taken on an earlier pass? */
  settled: boolean;
  /** Did the previous pass navigate, so this one is showing the restored URL? */
  navigating: boolean;
  /** The whole query string as it stands. */
  current: string;
  /** What storage holds for this screen — only read while `settled` is false. */
  saved: string;
  fallback: string;
}

/** What that pass should do. */
export interface FilterAction {
  /** Query string to restore, or `''` for none. */
  restore: string;
  /** Whether this pass should record the view. */
  record: boolean;
}

/**
 * The whole sequencing decision, as a function, because the part that can be wrong is WHEN each of
 * the two things happens — and an effect that navigates is nearly impossible to assert on without a
 * browser, which this suite does not have.
 *
 * The subtle case is the pass that issues a restore. It still holds the BARE url it arrived with,
 * so recording it would erase the very value being restored before the navigation could put it
 * back. It has to sit out, and so does the pass after it, which is merely showing what storage
 * already holds.
 */
export const runFilterPass = ({
  settled,
  navigating,
  current,
  saved,
  fallback,
}: FilterPass): FilterAction => {
  if (settled) return { restore: '', record: !navigating };
  const restore = chooseInitialView(current, saved, fallback);
  return { restore, record: restore === '' };
};

/**
 * Whether the pass now rendering is the ARRIVAL that is about to put a stored view back: nothing
 * settled yet, the address bar bare, and a view (or a fallback) to restore.
 *
 * The restore is an effect, so it lands one render late. Everything that render asks the server is
 * the BARE screen's question — the default month, the default order — and its answer is thrown
 * away the moment the stored view is in the address bar, which asks again. The odometer log asked
 * every request of its first view twice that way on every arrival from the sidebar (owner,
 * 2026-12-13: «منع تكرار الطلب في الصفحة»). A screen holds its requests while this is true.
 */
export const restoresOnArrival = ({
  settled,
  current,
  saved,
  fallback,
}: Omit<FilterPass, 'navigating'>): boolean =>
  !settled && chooseInitialView(current, saved, fallback) !== '';

/**
 * The URL a screen shows after switching tabs: everything the tab does not own, then what the tab
 * being opened had saved.
 *
 * Switching is not an arrival, so the "a URL that says something wins" rule cannot decide it — the
 * URL always says something, namely the filters of the tab being LEFT. Carrying those across is the
 * leak the scope exists to prevent, so the remembered names are dropped and the new tab's own are
 * put back. Everything else on the URL — the tab, a board date — is not this hook's to touch.
 */
export const scopedView = (
  current: URLSearchParams,
  remembered: readonly string[],
  saved: string,
): string => {
  const next = new URLSearchParams();
  for (const [name, value] of current) {
    if (!remembered.includes(name)) next.append(name, value);
  }
  for (const [name, value] of new URLSearchParams(saved)) next.append(name, value);
  return next.toString();
};

/**
 * Restores a screen's remembered view on a bare arrival, and records the view as it changes.
 *
 * @returns whether this render is the arrival about to put a stored view back
 * (`restoresOnArrival`): a screen that asks the server for its view holds those requests while it
 * is true, so the first thing it asks is the view it will show. Ignoring it changes nothing else.
 */
export const useRememberedFilters = (
  [sp, setSp]: ReturnType<typeof useSearchParams>,
  /**
   * The params this screen keeps — its filters, plus the view preferences (`sort`, `size`, `view`)
   * where it has them. Pass a module-level constant: a fresh array each render stays correct, since
   * only the projected string is a dependency, but it is pointless work.
   *
   * `page` does not belong here and is not filtered out for you — a screen that lists it is stating
   * something the rest of the app disagrees with, and the coverage test says so.
   */
  remembered: readonly string[],
  /**
   * Where a screen starts when it has nothing else to go on — e.g. screening opens on the work that
   * is actually waiting rather than on every screening ever done. It is the LAST fallback, never an
   * override: a URL beats it, and so does the view this user left behind, because a default that
   * reimposes itself over either would be a bug wearing a helpful face.
   */
  fallback = '',
  /**
   * Which drawer of a tabbed screen these filters belong to — the tab's own value, never stored as
   * a filter. Leave it out and the screen gets one memory for its path, which is what all but a
   * handful want.
   */
  scope = '',
): boolean => {
  const { pathname } = useLocation();
  const settled = useRef(false);
  const navigating = useRef(false);
  const opened = useRef(scope);
  // React Router rebuilds `setSp` whenever the params object changes, so it cannot be left out of
  // the dependencies and cannot be relied on to change only when the view does. Remembering what
  // was last written keeps a re-render from rewriting the same string on a busy list.
  const written = useRef<string | null>(null);
  const current = sp.toString();
  const keep = rememberedOnly(sp, remembered);
  // Storage is read here only on the passes before the decision is taken — the arrival's.
  const restoring = restoresOnArrival({
    settled: settled.current,
    current,
    saved: settled.current ? '' : readDeclared(pathname, scope, remembered),
    fallback,
  });

  useEffect(() => {
    // A tab switch is the one move that changes which memory is in play without being an arrival.
    if (settled.current && scope !== opened.current) {
      opened.current = scope;
      navigating.current = true;
      setSp(
        new URLSearchParams(scopedView(sp, remembered, readDeclared(pathname, scope, remembered))),
        {
          replace: true,
        },
      );
      return;
    }
    const action = runFilterPass({
      settled: settled.current,
      navigating: navigating.current,
      current,
      saved: settled.current ? '' : readDeclared(pathname, scope, remembered),
      fallback,
    });
    settled.current = true;
    navigating.current = action.restore !== '';
    if (action.restore !== '') {
      setSp(new URLSearchParams(action.restore), { replace: true });
      return;
    }
    const entry = `${pathname}#${scope}\n${keep}`;
    if (!action.record || written.current === entry) return;
    written.current = entry;
    write(pathname, scope, keep);
  }, [pathname, scope, current, keep, fallback, remembered, sp, setSp]);

  return restoring;
};
