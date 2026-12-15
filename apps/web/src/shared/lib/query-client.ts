// TanStack Query client + GLOBAL error handling (ADR-013). Server state lives here; every
// unhandled failure surfaces as a toast in the caller's locale. Component-level Error states
// (see shared/ui/states) still render inline for a query's FIRST load — we only toast a query
// error when it fails a background refetch of data already on screen, so initial-load failures
// aren't shown twice. Mutations that declare their own onError opt out of the global toast.
//
// NO NETWORK (ADR-044). Every mutation runs with `networkMode: 'always'`: one sent without a
// network fails at once, worded `OFFLINE` (`errors.ts`), and is never paused to be replayed on
// reconnect. TanStack's default paused it and sent it when the browser came back online, which for
// an approval or a money action is later than the person meant, and after they may have tapped it
// again. A query that holds data keeps the default: it pauses on that data while not online
// (`platform/offline/connectivity.ts` drives `onlineManager`), and a refetch that fails as the
// connection drops is not toasted, because the offline banner says it once for every screen. A read
// somebody awaits (`fetchQuery`) is not paused: it runs at once, like a mutation (below).
//
// A QUERY WITH NOTHING TO SHOW IS NOT PAUSED. A paused first load is neither loading nor failed —
// TanStack reads it as `isLoading: false`, `isError: false`, `data: undefined` — and the screens
// read that as loaded and empty: an ID card «with no national ID», a log with no rows. So a query
// with no data yet runs with `networkMode: 'always'`: without a network it fails, the screen shows
// its error and its Retry, and it loads itself on reconnect (a query in error, with no data, is
// stale, and `refetchOnReconnect` stays on). The mode is decided each time the options are
// defaulted, which every observer does on every render, from what the cache holds for that key.
import {
  MutationCache,
  QueryCache,
  QueryClient,
  onlineManager,
  type DefaultError,
  type DefaultedQueryObserverOptions,
  type FetchQueryOptions,
  type Query,
  type QueryKey,
  type QueryObserverOptions,
  type StaleTime,
} from '@tanstack/react-query';
import { ErrorCodes } from '@ecms/contracts';
import { store } from '../../store';
import { toast } from '../ui/toast/toast-store';
import { ApiError, unansweredAs } from './api-client';
import { companyFactsMissingToast, errorMessage, networkErrorMessage } from './errors';

/**
 * The global toast: a failure, worded in the reader's language. A contract refused for a company
 * fact (A29) is a short title with where to complete the facts under it — a toast's title is one
 * line, cut short past its width; every other failure is its one-line title, as before.
 */
export const toastFailure = (error: unknown): void => {
  const locale = store.getState().locale.locale;
  const split = companyFactsMissingToast(error, locale);
  if (split !== null) {
    toast.error(split.title, split.description);
    return;
  }
  toast.error(errorMessage(error, locale));
};

/**
 * The `onError` of a request a page sends by itself as somebody edits or opens it, whose answer is
 * only drawn (a preview redrawn after each edit, a server-side check of a form). A failure that met
 * no answer while the page is not online is not toasted: the offline banner says it once, where a
 * toast would come after every edit, and nothing waits to be sent (ADR-044 decision 5). One that
 * met no answer while online is that request's own (a gateway's 504 on a heavy render, a blip),
 * with no banner to say it, so it is toasted, worded `NETWORK`: it changed nothing, and «may
 * already have been done» would claim an action nobody took. Any other failure, the api's own
 * refusal included, is toasted as the global handler toasts it.
 */
export const toastUnlessUnanswered = (error: unknown): void => {
  const unanswered = unansweredAs(error);
  if (unanswered === null) {
    toastFailure(error);
    return;
  }
  // Never sent (the browser reported no network), or the banner is up: it is said there.
  if (unanswered === 'notSent' || !onlineManager.isOnline()) return;
  toast.error(networkErrorMessage(store.getState().locale.locale));
};

/** A `staleTime` as TanStack reads it: a number, `'static'`, or a function of the query. */
const staleTimeOf = (staleTime: unknown, query: Query): StaleTime | undefined =>
  typeof staleTime === 'function'
    ? (staleTime as (query: Query) => StaleTime)(query)
    : (staleTime as StaleTime | undefined);

/** The app's client: TanStack's own, with a query's network mode decided by what it holds. */
class EcmsQueryClient extends QueryClient {
  override defaultQueryOptions<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options:
      | QueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>
      | DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
  ): DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey> {
    const defaulted = super.defaultQueryOptions(options);
    // Already decided when these options were first defaulted; or a mode of the query's own (the
    // session bootstrap's, App.tsx).
    if (defaulted === options || defaulted.networkMode !== undefined) return defaulted;
    if (this.getQueryCache().get(defaulted.queryHash)?.state.data !== undefined) return defaulted;
    return { ...defaulted, networkMode: 'always' };
  }

  /**
   * A read somebody waits on: `fetchQuery`, which `prefetchQuery` and `ensureQueryData` call too.
   * Every caller in the app awaits it in a handler (a form rebased after a stale save, the map's
   * edit mode, a memo to print). It runs at once with `networkMode: 'always'`, like a mutation,
   * whatever the cache holds: paused on held data, its promise would neither settle nor fail while
   * not online, the spinner would turn with no error, and the rest of the handler would run by
   * itself once the api answered again, long after the click.
   *
   * A fetch of the key already under way would be joined, and waited on with it: one paused (a
   * screen mounted while not online), or one still in flight that can pause later (a screen's
   * refetch on the data it holds runs in TanStack's default mode, and once the signal drops its
   * retry waits for the connection). So it is cancelled first, quietly, as TanStack cancels one for
   * a refetch of its own (`cancelRefetch`), and its waiters get this fetch's answer. A first load in
   * flight is joined: it holds no data, so it already runs with `networkMode: 'always'` (above).
   */
  override fetchQuery<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam>,
  ): Promise<TData> {
    // The query and its staleness as `super.fetchQuery` finds them, so the two never disagree.
    const defaulted = this.defaultQueryOptions(options);
    const held = this.getQueryCache().get(defaulted.queryHash);
    const underWay =
      held !== undefined &&
      (held.state.fetchStatus === 'paused' ||
        (held.state.fetchStatus === 'fetching' && held.state.data !== undefined));
    // Only when this read will fetch: data fresh enough for it is handed back without one.
    if (underWay && held.isStaleByTime(staleTimeOf(defaulted.staleTime, held))) {
      void held.cancel({ silent: true });
    }
    return super.fetchQuery({ ...options, networkMode: 'always' });
  }
}

/**
 * Whether a query's page shows this failure by itself — a query says so with `meta.pageShows`, a
 * test of the error. A task page that says «هذه المهمة لم تعد متاحة لك» needs no toast saying the
 * same; any other failure of that query is still toasted.
 */
const pageShows = (meta: Record<string, unknown> | undefined, error: unknown): boolean => {
  const shows = meta?.pageShows;
  return typeof shows === 'function' && (shows as (error: unknown) => unknown)(error) === true;
};

/**
 * A failed read is tried once more — unless the server stopped it at its time limit
 * (`QUERY_TIMEOUT`, 503): the same read would run as long again, and the reader is asked to narrow
 * it instead.
 */
export const retryRead = (failureCount: number, error: unknown): boolean =>
  failureCount < 1 && !(error instanceof ApiError && error.code === ErrorCodes.QUERY_TIMEOUT);

export const queryClient = new EcmsQueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: retryRead,
      refetchOnWindowFocus: false,
    },
    mutations: {
      networkMode: 'always',
    },
  },
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (!onlineManager.isOnline()) return;
      if (pageShows(query.meta, error)) return;
      if (query.state.data !== undefined) toastFailure(error);
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError === undefined) toastFailure(error);
    },
  }),
});
