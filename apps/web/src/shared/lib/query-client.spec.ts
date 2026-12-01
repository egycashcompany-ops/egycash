// No network, as the query client meets it (ADR-043, offline-mode design §3.8).
//
// A mutation sent without a network fails at once and is never paused to be sent later: TanStack's
// default held it and fired it on reconnect, which for an approval or a money action is later than
// the person meant. And a query that fails as the connection drops raises no toast of its own: the
// offline banner says it once for every screen. Driven through the REAL client, with TanStack's own
// online manager switched as `platform/offline/connectivity.ts` switches it.
import { onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { store } from '../../store';
import { toast } from '../ui/toast/toast-store';
import { errorMessage } from './errors';
import { queryClient } from './query-client';

const offlineMessage = (): string =>
  errorMessage(new TypeError('Failed to fetch'), store.getState().locale.locale);

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a mutation without a network fails at once (ADR-043)', () => {
  it('runs every mutation with networkMode always', () => {
    expect(queryClient.getDefaultOptions().mutations?.networkMode).toBe('always');
  });

  it('an approval tapped while offline is sent once, fails with OFFLINE, and is never replayed', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    onlineManager.setOnline(false);
    const error = vi.spyOn(toast, 'error');
    const send = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));

    const mutation = queryClient.getMutationCache().build(queryClient, { mutationFn: send });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(TypeError);

    // Not paused: it ran, and its failure is the state it ends in.
    expect(send).toHaveBeenCalledTimes(1);
    expect(mutation.state.isPaused).toBe(false);
    expect(mutation.state.status).toBe('error');
    // The global notifier words it as the action that needs a connection.
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(offlineMessage());
    expect([
      'هذا الإجراء يحتاج إلى اتصال بالإنترنت.',
      'This action needs an internet connection.',
    ]).toContain(offlineMessage());

    // The connection returns: nothing is sent behind the person's back.
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a mutation that declares its own onError still words it itself, as before', async () => {
    onlineManager.setOnline(false);
    const error = vi.spyOn(toast, 'error');
    const own = vi.fn();
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationFn: () => Promise.reject(new TypeError('Failed to fetch')),
      onError: own,
    });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(TypeError);
    expect(own).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('no query toast while not online', () => {
  const key = ['spec', 'offline-toast'];

  /** A screen's data on hand, then a refetch that fails as the connection goes. */
  const refetchFailing = async (goOffline: boolean): Promise<void> => {
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve(1) });
    await queryClient
      .fetchQuery({
        queryKey: key,
        staleTime: 0,
        retry: false,
        queryFn: () => {
          // The request outcome reaches connectivity before the rejection reaches the cache.
          if (goOffline) onlineManager.setOnline(false);
          return Promise.reject(new TypeError('Failed to fetch'));
        },
      })
      .catch(() => undefined);
  };

  it('stays quiet when the refetch fails because the page is no longer online', async () => {
    const error = vi.spyOn(toast, 'error');
    await refetchFailing(true);
    expect(error).not.toHaveBeenCalled();
  });

  it('still toasts a background refetch that fails while online', async () => {
    const error = vi.spyOn(toast, 'error');
    await refetchFailing(false);
    expect(error).toHaveBeenCalledTimes(1);
  });
});
