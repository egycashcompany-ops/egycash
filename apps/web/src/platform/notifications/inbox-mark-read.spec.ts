// The inbox's mark-read on opening a push says nothing when it fails (ADR-043 decision 5).
//
// A notification opened from a push is marked read by the page itself, in an effect: nobody tapped
// anything. Offline that write fails at once, like every mutation, and the global toast reported
// it, a failure the person did not cause. So the effect has a mutation of its own whose `onError`
// keeps it from the toast, and the row's «mark read» button, a tap, keeps the toast.
//
// The suite cannot mount the page and run its effect (no DOM, see `vitest.config.ts`). So the
// wiring is read from the page's source, and what each of its two mutations does offline is shown
// through the real query client and the real api call.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/lib/query-client';
import { toast } from '../../shared/ui/toast/toast-store';
import { markNotificationRead } from './notification-api';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The page's code, its comments taken out. */
const INBOX = readFileSync(resolve(HERE, 'pages/NotificationsInboxPage.tsx'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');

/** Each `const <name> = useMutation({ … });` of the page: its name and its options. */
const mutations = [...INBOX.matchAll(/const (\w+) = useMutation\(\{([\s\S]*?)\}\);/g)].map(
  ([, name = '', options = '']) => ({ name, options }),
);
const markReads = mutations.filter(({ options }) =>
  /mutationFn: markNotificationRead\b/.test(options),
);
const quiet = markReads.filter(({ options }) => /\bonError: \(\) => undefined\b/.test(options));
const loud = markReads.filter(({ options }) => !/\bonError\b/.test(options));

describe('the inbox’s two mark-reads', () => {
  it('has one that stays quiet on failure, and one that keeps the toast', () => {
    expect(markReads).toHaveLength(2);
    expect(quiet).toHaveLength(1);
    expect(loud).toHaveLength(1);
  });

  it('marks a notification opened from a push read through the quiet one', () => {
    expect(INBOX).toContain(`const markRead = ${quiet[0]?.name}.mutate;`);
    const effect = /useEffect\(\(\) => \{([\s\S]*?)\}, \[focused\?\.id\]\);/.exec(INBOX)?.[1];
    expect(effect).toBeDefined();
    expect(effect).toMatch(/if \(focused\.readAt === null\) markRead\(focused\.id\);/);
    expect(effect).not.toMatch(/\.mutate\(/);
  });

  it('marks a row read on its button through the one that keeps the toast', () => {
    expect(INBOX).toContain(`onClick={() => ${loud[0]?.name}.mutate(notification.id)}`);
    expect(INBOX).not.toContain(`${quiet[0]?.name}.mutate(notification.id)`);
  });
});

describe('opened offline', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    queryClient.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** The mark-read sent with no network, as `useMutation` sends it, with these options. */
  const markReadOffline = async (onError?: () => undefined): Promise<void> => {
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    onlineManager.setOnline(false);
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationFn: markNotificationRead,
      ...(onError === undefined ? {} : { onError }),
    });
    await expect(mutation.execute('n-1')).rejects.toBeInstanceOf(TypeError);
  };

  it('the page’s own mark-read fails without a toast', async () => {
    const error = vi.spyOn(toast, 'error');
    await markReadOffline(() => undefined);
    expect(error).not.toHaveBeenCalled();
  });

  it('the button’s mark-read, a tap, is told it needs a connection', async () => {
    const error = vi.spyOn(toast, 'error');
    await markReadOffline();
    expect(error).toHaveBeenCalledTimes(1);
    expect([
      'هذا الإجراء يحتاج إلى اتصال بالإنترنت.',
      'This action needs an internet connection.',
    ]).toContain(error.mock.calls[0]?.[0]);
  });
});
