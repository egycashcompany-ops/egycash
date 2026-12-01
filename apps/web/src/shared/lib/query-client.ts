// TanStack Query client + GLOBAL error handling (ADR-013). Server state lives here; every
// unhandled failure surfaces as a toast in the caller's locale. Component-level Error states
// (see shared/ui/states) still render inline for a query's FIRST load — we only toast a query
// error when it fails a background refetch of data already on screen, so initial-load failures
// aren't shown twice. Mutations that declare their own onError opt out of the global toast.
//
// NO NETWORK (ADR-043). Every mutation runs with `networkMode: 'always'`: one sent without a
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
import { store } from '../../store';
import { toast } from '../ui/toast/toast-store';
import { unansweredAs } from './api-client';
import { errorMessage } from './errors';

/** The global toast: a failure, worded in the reader's language. */
export const toastFailure = (error: unknown): void => {
  toast.error(errorMessage(error, store.getState().locale.locale));
};

/**
 * The `onError` of a request a page sends by itself as somebody edits or opens it, whose answer is
 * only drawn (a preview redrawn after each edit, a server-side check of a form). A failure that met
 * no answer is not toasted: the offline banner says it once, where a toast would come after every
 * edit, and nothing waits to be sent (ADR-043 decision 5). Any other failure, the api's own refusal
 * included, is toasted as the global handler toasts it.
 */
export const toastUnlessUnanswered = (error: unknown): void => {
  if (unansweredAs(error) === null) toastFailure(error);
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
   * A refetch of the key already paused (a screen mounted while not online) would be joined, and
   * waited on with it, so it is cancelled first, quietly, as TanStack cancels one for a refetch of
   * its own; its waiters get this fetch's answer.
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
    const held = this.getQueryCache().find({ queryKey: options.queryKey, exact: true });
    if (held?.state.fetchStatus === 'paused') {
      // Only when this read will fetch: data fresh enough for it is handed back without one.
      const staleTime =
        options.staleTime ?? this.defaultQueryOptions({ queryKey: options.queryKey }).staleTime;
      if (held.isStaleByTime(staleTimeOf(staleTime, held))) void held.cancel({ silent: true });
    }
    return super.fetchQuery({ ...options, networkMode: 'always' });
  }
}

export const queryClient = new EcmsQueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: {
      networkMode: 'always',
    },
  },
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (!onlineManager.isOnline()) return;
      if (query.state.data !== undefined) toastFailure(error);
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError === undefined) toastFailure(error);
    },
  }),
});
