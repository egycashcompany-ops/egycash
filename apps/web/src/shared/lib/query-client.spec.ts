// No network, as the query client meets it (ADR-044, offline-mode design §3.8).
//
// A mutation sent without a network fails at once and is never paused to be sent later: TanStack's
// default held it and fired it on reconnect, which for an approval or a money action is later than
// the person meant. And a query that fails as the connection drops raises no toast of its own: the
// offline banner says it once for every screen. Driven through the REAL client, with TanStack's own
// online manager switched as `platform/offline/connectivity.ts` switches it.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QueryObserver, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import { store } from '../../store';
import { setLocale } from '../../store/localeSlice';
import { toast } from '../ui/toast/toast-store';
import { ApiError, post } from './api-client';
import { errorMessage } from './errors';
import { queryClient, toastFailure } from './query-client';

/** `actionNeedsConnection`, in whichever language the store speaks. */
const OFFLINE_WORDS = [
  'هذا الإجراء يحتاج إلى اتصال بالإنترنت.',
  'This action needs an internet connection.',
];

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  vi.resetAllMocks().restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a mutation without a network fails at once (ADR-044)', () => {
  it('runs every mutation with networkMode always', () => {
    expect(queryClient.getDefaultOptions().mutations?.networkMode).toBe('always');
  });

  it('an approval tapped while offline is sent once, fails with OFFLINE, and is never replayed', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', fetch);
    onlineManager.setOnline(false);
    const error = vi.spyOn(toast, 'error');
    const send = vi.fn(() => post('/approvals/a-1/approve', {}));

    const mutation = queryClient.getMutationCache().build(queryClient, { mutationFn: send });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(TypeError);

    // Not paused: it ran, and its failure is the state it ends in.
    expect(send).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(mutation.state.isPaused).toBe(false);
    expect(mutation.state.status).toBe('error');
    // The global notifier words it as the action that needs a connection: it never left.
    expect(error).toHaveBeenCalledTimes(1);
    expect(OFFLINE_WORDS).toContain(error.mock.calls[0]?.[0]);

    // The connection returns: nothing is sent behind the person's back.
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    expect(send).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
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

describe('a failure the page shows by itself (meta.pageShows)', () => {
  const key = ['spec', 'page-shows'];
  const shows = (error: unknown): boolean => error instanceof RangeError;

  const refetchFailingWith = async (failure: Error): Promise<void> => {
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve(1) });
    await queryClient
      .fetchQuery({
        queryKey: key,
        staleTime: 0,
        retry: false,
        meta: { pageShows: shows },
        queryFn: () => Promise.reject(failure),
      })
      .catch(() => undefined);
  };

  it('is not toasted: the page says it in its own words', async () => {
    const error = vi.spyOn(toast, 'error');
    await refetchFailingWith(new RangeError('lost'));
    expect(error).not.toHaveBeenCalled();
  });

  it('leaves any other failure of that query to the toast', async () => {
    const error = vi.spyOn(toast, 'error');
    await refetchFailingWith(new TypeError('Failed to fetch'));
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe('a query with nothing to show is never paused (offline-mode design §3.8)', () => {
  // Mounted, as `QueryClientProvider` mounts it: that is what hears the reconnect.
  beforeEach(() => {
    queryClient.mount();
  });
  afterEach(() => {
    queryClient.unmount();
  });

  // A paused first load reads as loaded and empty (`isLoading` and `isError` both false, no data):
  // an ID card «with no national ID». Without data it fails instead, and shows its error.
  it('fails a first load while not online, so the screen shows its error and its Retry', async () => {
    onlineManager.setOnline(false);
    const queryFn = vi.fn((): Promise<string> => Promise.reject(new TypeError('Failed to fetch')));
    const observer = new QueryObserver(queryClient, {
      queryKey: ['spec', 'first-load'],
      queryFn,
      retry: false,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
    const result = observer.getCurrentResult();
    expect(result.isPaused).toBe(false);
    expect(result.data).toBeUndefined();
    expect(queryFn).toHaveBeenCalledTimes(1);

    // …and loads itself once the connection is back.
    queryFn.mockImplementation(() => Promise.resolve('card'));
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe('card'));
    unsubscribe();
  });

  it('pauses a refetch on the data it holds, and sends it on reconnect', async () => {
    const key = ['spec', 'held'];
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve('before') });
    onlineManager.setOnline(false);
    const queryFn = vi.fn(() => Promise.resolve('after'));
    // The screen's own query, as `useQuery` holds it: its refetches are the ones that pause.
    const observer = new QueryObserver(queryClient, { queryKey: key, queryFn, staleTime: 0 });
    const unsubscribe = observer.subscribe(() => undefined);
    const refetch = queryClient.refetchQueries({ queryKey: key });
    await vi.waitFor(() =>
      expect(queryClient.getQueryCache().find({ queryKey: key })?.state.fetchStatus).toBe('paused'),
    );
    expect(queryFn).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(key)).toBe('before');
    await refetch;
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe('after'));
    expect(queryFn).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  // A read somebody awaits in a handler (a form rebased after a stale save, the map's edit mode, a
  // memo to print) is never paused: paused, its promise would neither settle nor fail, and the
  // handler would finish by itself once the api answered again, long after the click.
  it('runs a read somebody awaits at once, held data or not, like a mutation', async () => {
    const key = ['spec', 'awaited'];
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve('before') });
    onlineManager.setOnline(false);
    const queryFn = vi.fn((): Promise<string> => Promise.reject(new TypeError('Failed to fetch')));
    await expect(
      queryClient.fetchQuery({ queryKey: key, queryFn, staleTime: 0, retry: false }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(queryFn).toHaveBeenCalledTimes(1);
    // What the screen shows is kept.
    expect(queryClient.getQueryData(key)).toBe('before');

    // The api answering meanwhile, with connectivity yet to hear it: the read gets its answer.
    queryFn.mockImplementation(() => Promise.resolve('after'));
    await expect(queryClient.fetchQuery({ queryKey: key, queryFn, staleTime: 0 })).resolves.toBe(
      'after',
    );
  });

  it('never joins a refetch already paused on the key: it cancels it, and both get its answer', async () => {
    const key = ['spec', 'paused-then-awaited'];
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve('before') });
    onlineManager.setOnline(false);
    const queryFn = vi.fn(() => Promise.resolve('after'));
    // A screen mounted while not online: its refetch pauses on what it holds.
    const observer = new QueryObserver(queryClient, { queryKey: key, queryFn, staleTime: 0 });
    const unsubscribe = observer.subscribe(() => undefined);
    const background = observer.refetch();
    await vi.waitFor(() =>
      expect(queryClient.getQueryCache().find({ queryKey: key })?.state.fetchStatus).toBe('paused'),
    );

    await expect(queryClient.fetchQuery({ queryKey: key, queryFn, staleTime: 0 })).resolves.toBe(
      'after',
    );
    expect((await background).data).toBe('after');
    expect(queryFn).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  // A screen's refetch still in flight on a weak signal runs in TanStack's default mode (it holds
  // data): joined, the read would pause with it once the signal drops and its retry waits for it.
  it('never joins a refetch still in flight on the key either: it cancels it, and runs its own', async () => {
    const key = ['spec', 'in-flight-then-awaited'];
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve('before') });
    const stalls: ((error: Error) => void)[] = [];
    const stalled = vi.fn(
      () =>
        new Promise<string>((_resolve, reject) => {
          stalls.push(reject);
        }),
    );
    // Mounted on stale data, the screen refetches at once; its request stalls.
    const observer = new QueryObserver(queryClient, {
      queryKey: key,
      queryFn: stalled,
      staleTime: 0,
      retry: 1,
      retryDelay: 0,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    expect(stalled).toHaveBeenCalledTimes(1);

    const queryFn = vi.fn((): Promise<string> => Promise.reject(new TypeError('Failed to fetch')));
    const read = queryClient.fetchQuery({ queryKey: key, queryFn, staleTime: 0, retry: false });
    // The signal drops: the stalled request fails, and a retry of it waits for the connection.
    onlineManager.setOnline(false);
    for (const fail of stalls) fail(new TypeError('Failed to fetch'));

    await expect(read).rejects.toBeInstanceOf(TypeError);
    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(key)).toBe('before');
    unsubscribe();
  });

  // As TanStack reads it: a `staleTime` given as `undefined` is none (0), not the client's default.
  it('decides whether the read fetches as TanStack does, a staleTime given as undefined included', async () => {
    const key = ['spec', 'undefined-stale-time'];
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve('before') });
    onlineManager.setOnline(false);
    const queryFn = vi.fn(() => Promise.resolve('after'));
    const observer = new QueryObserver(queryClient, { queryKey: key, queryFn, staleTime: 0 });
    const unsubscribe = observer.subscribe(() => undefined);
    const background = observer.refetch();
    await vi.waitFor(() =>
      expect(queryClient.getQueryCache().find({ queryKey: key })?.state.fetchStatus).toBe('paused'),
    );

    // A caller's options spread in, with no staleTime of their own.
    const given = { staleTime: undefined } as unknown as { staleTime: number };
    await expect(queryClient.fetchQuery({ queryKey: key, queryFn, ...given })).resolves.toBe(
      'after',
    );
    expect((await background).data).toBe('after');
    expect(queryFn).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('hands back data fresh enough for the read without a request, a paused refetch left alone', async () => {
    const key = ['spec', 'fresh-enough'];
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve('before') });
    onlineManager.setOnline(false);
    const queryFn = vi.fn(() => Promise.resolve('after'));
    const observer = new QueryObserver(queryClient, { queryKey: key, queryFn, staleTime: 0 });
    const unsubscribe = observer.subscribe(() => undefined);
    const background = observer.refetch();
    await vi.waitFor(() =>
      expect(queryClient.getQueryCache().find({ queryKey: key })?.state.fetchStatus).toBe('paused'),
    );

    await expect(
      queryClient.fetchQuery({ queryKey: key, queryFn, staleTime: 5 * 60_000 }),
    ).resolves.toBe('before');
    expect(queryFn).not.toHaveBeenCalled();
    // The screen's own refetch still waits for the connection, and is sent once it is back.
    onlineManager.setOnline(true);
    expect((await background).data).toBe('after');
    unsubscribe();
  });

  it('leaves a query its own network mode', () => {
    const options = queryClient.defaultQueryOptions({
      queryKey: ['spec', 'own-mode'],
      networkMode: 'online',
    });
    expect(options.networkMode).toBe('online');
    expect(queryClient.defaultQueryOptions({ queryKey: ['spec', 'nothing'] }).networkMode).toBe(
      'always',
    );
  });
});

// ADR-044 decision 5: nothing defers a write, so no call site sets a network mode of its own. The
// default here and the session bootstrap's (App.tsx) are the only two; a mutation given `'online'`
// or `'offlineFirst'` would be paused offline and replayed on reconnect again.
describe('no call site sets its own networkMode', () => {
  const SRC = fileURLToPath(new URL('../../', import.meta.url));

  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.(ts|tsx)$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [path] : [];
    });

  /** The code, its comments taken out. */
  const code = (path: string): string =>
    readFileSync(path, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('is set only in the query client and in the bootstrap query', () => {
    const found = sources(SRC)
      .filter((path) => /\bnetworkMode\b/.test(code(path)))
      .map((path) => relative(SRC, path).split('\\').join('/'))
      .sort();
    expect(found).toEqual(['platform/app/App.tsx', 'shared/lib/query-client.ts']);
    const app = code(join(SRC, 'platform/app/App.tsx'));
    expect(app.match(/\bnetworkMode\b/g)).toHaveLength(1);
    expect(app).toMatch(
      /queryKey: \['platform', 'auth', 'bootstrap'\],[^}]*networkMode: 'always',/,
    );
  });
});

// A29 — a toast's title is one line, cut short with … past its width. The contract refused for a
// company fact said its whole sentence as the title, and the reader never saw where to complete the
// facts: it is a short title now, with the rest as its description. Every other failure keeps the
// one-line title it had.
describe('the global toast of a failure', () => {
  const refused = (field: string): ApiError =>
    new ApiError(ErrorCodes.CONTRACT_VARIABLES_MISSING, 'missing required values', 422, [
      { field, code: 'VALUE_MISSING', message: 'required value is empty' },
    ]);
  const before = store.getState().locale.locale;
  afterEach(() => {
    store.dispatch(setLocale(before));
  });

  it('says a contract refused for a company fact as a short title, with where to go under it', () => {
    const error = vi.spyOn(toast, 'error');
    store.dispatch(setLocale('ar'));
    toastFailure(refused('company.signatoryName'));
    store.dispatch(setLocale('en'));
    toastFailure(refused('company.headOfficeAddress'));
    expect(error.mock.calls).toEqual([
      [
        'تعذّر توليد العقد.',
        '«بيانات الشركة في أوراق التعيين» ناقصة. أكملها في صفحة «قوالب العقود» ثم أعد التوليد.',
      ],
      [
        'The contract cannot be generated.',
        'The company facts on the hiring papers are incomplete. Complete them on the «Contract templates» page, then generate again.',
      ],
    ]);
  });

  it('raises it so from a mutation with no onError of its own — «توليد المستند» on the contract', async () => {
    const error = vi.spyOn(toast, 'error');
    store.dispatch(setLocale('ar'));
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationFn: () => Promise.reject(refused('company.legalRepresentativeName')),
    });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(ApiError);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]).toEqual([
      'تعذّر توليد العقد.',
      '«بيانات الشركة في أوراق التعيين» ناقصة. أكملها في صفحة «قوالب العقود» ثم أعد التوليد.',
    ]);
  });

  it('keeps every other failure its one-line title, with no description', () => {
    const error = vi.spyOn(toast, 'error');
    store.dispatch(setLocale('ar'));
    const others = [
      refused('employee.fullName'),
      new ApiError(ErrorCodes.CONTRACT_VARIABLES_MISSING, 'missing required values: x', 422),
      new ApiError('CONFLICT', 'conflict', 409),
      new ApiError('INTERNAL', 'Unexpected error', 500),
    ];
    for (const other of others) toastFailure(other);
    expect(error.mock.calls).toEqual(others.map((other) => [errorMessage(other, 'ar')]));
  });
});
