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
// connection drops is not toasted, because the offline banner says it once for every screen.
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
  type QueryKey,
  type QueryObserverOptions,
} from '@tanstack/react-query';
import { store } from '../../store';
import { toast } from '../ui/toast/toast-store';
import { errorMessage } from './errors';

const notify = (error: unknown): void => {
  toast.error(errorMessage(error, store.getState().locale.locale));
};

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
      if (query.state.data !== undefined) notify(error);
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError === undefined) notify(error);
    },
  }),
});
