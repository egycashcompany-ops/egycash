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
// again. Queries keep the default: they pause on the data they hold while not online
// (`platform/offline/connectivity.ts` drives `onlineManager`), and a refetch that fails as the
// connection drops is not toasted, because the offline banner says it once for every screen.
import { MutationCache, QueryCache, QueryClient, onlineManager } from '@tanstack/react-query';
import { store } from '../../store';
import { toast } from '../ui/toast/toast-store';
import { errorMessage } from './errors';

const notify = (error: unknown): void => {
  toast.error(errorMessage(error, store.getState().locale.locale));
};

export const queryClient = new QueryClient({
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
